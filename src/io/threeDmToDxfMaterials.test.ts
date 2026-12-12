import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { importThreeDm, type ThreeDmLike } from "./threeDmImport";
import { mergeThreeDm } from "../commands/file/mergeThreeDm";
import { amdrJson, deserialize, serialize } from "./amdr";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing, Drawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import { loadKernel } from "../engine/scene/boolean";
import type { EntityId } from "../engine/scene/entity";
import type { CommandDef } from "../commands/types";
import { importDxf } from "./dxfImport";
import { wordOfColor } from "./acadMaterial";
import { corpusPath, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔ THE LOSSY DIRECTION — a 3DM material leaving through DXF
 * (`docs/internal/MATERIALS_SCOPE.md` §7.5, §8). DXF has no physically-based half, no
 * emission, reflection or transmission colour, no Fresnel and no texture
 * repeat: each is REPORTED by name, and what DXF CAN hold arrives as the value
 * the SOURCE archive held, read by the 3DM library before Draft touched it — and the
 * DXF read by ezdxf when it is here, by Draft's reader always.
 *
 *     .3dm → importThreeDm → mergeThreeDm → .amdr → reopen → exportDxf → re-read
 */

interface RawColor {
  r: number;
  g: number;
  b: number;
  a: number;
}
interface RawMaterial {
  name: string;
  diffuseColor: RawColor;
  ambientColor: RawColor;
  specularColor: RawColor;
  emissionColor: RawColor;
  shine: number;
  transparency: number;
  indexOfRefraction: number;
  reflectivity: number;
  fresnelReflections: boolean;
  toPhysicallyBased(): void;
  physicallyBased(): { metallic: number; roughness: number };
  setBitmapTextureFilename(name: string): boolean;
}
interface RawThreeDm {
  File3dm: { new (): RawFile };
  Material: new () => RawMaterial;
  Layer: new () => { name: string; color: RawColor };
  ObjectAttributes: new () => { layerIndex: number; materialIndex: number; materialSource: unknown };
  ObjectMaterialSource: { MaterialFromObject: unknown };
  BoundingBox: new (min: number[], max: number[]) => unknown;
  Brep: { createFromBoundingBox(b: unknown): unknown };
}
interface RawFile {
  materials(): { add(m: RawMaterial): void };
  layers(): { add(l: unknown): void };
  objects(): { addBrep(b: unknown, a: unknown): void };
  toByteArray(): Uint8Array;
}

let reader: ThreeDmLike;
let raw: RawThreeDm;
beforeAll(async () => {
  const { loadThreeDm } = await import("./threeDmLoader");
  reader = await loadThreeDm();
  raw = reader as unknown as RawThreeDm;
  await loadKernel();
}, 120_000);

function context(drawing: Drawing) {
  const said: string[] = [];
  let n = 0;
  const ctx = {
    drawing,
    history: new History(),
    nextId: () => `t${++n}` as EntityId,
    echo: (text: string) => said.push(text),
  } as unknown as Parameters<CommandDef["run"]>[0];
  return { ctx, said };
}

function throughDxf(source: Uint8Array) {
  const d = new Drawing("d", "D");
  const { ctx } = context(d);
  expect(mergeThreeDm(ctx, importThreeDm(source, () => ctx.nextId(), reader, "", "unitless"))).toBe(true);
  const { drawing } = deserialize(JSON.parse(amdrJson(serialize(d))) as unknown, "reopened");
  const reopened = createDrawing();
  reopened.adoptFrom(drawing);
  return { reopened, out: exportDxf(reopened, "R2000", "millimeters") };
}

type EzMaterial = Record<string, unknown>;
function ezdxf(text: string): { materials: Record<string, EzMaterial>; entities: { layer: string; material: string | null }[] } | null {
  const path = `${tmpdir()}/amdr-3dm-dxf-${Date.now()}-${Math.random().toString(36).slice(2)}.dxf`;
  writeFileSync(path, text);
  try {
    const script = decodeURIComponent(new URL("../../tools/ezdxfMaterialOracle.py", import.meta.url).pathname);
    const r = spawnSync("python3", [script, path], { encoding: "utf8" });
    return r.status === 0 ? JSON.parse(r.stdout as string) : null;
  } catch {
    return null;
  } finally {
    try {
      unlinkSync(path);
    } catch {
      /* not the test */
    }
  }
}

/** A Brass PBR material and a legacy Steel one with an emission colour, each on its own box. */
function syntheticModel(): { bytes: Uint8Array; brass: RawColor; steel: RawColor } {
  const f = new raw.File3dm();
  const brass = new raw.Material();
  brass.name = "Brass";
  brass.diffuseColor = { r: 181, g: 166, b: 66, a: 255 };
  brass.ambientColor = { r: 20, g: 18, b: 7, a: 255 };
  brass.specularColor = { r: 240, g: 230, b: 200, a: 255 };
  brass.shine = 51;
  brass.transparency = 0.25;
  brass.indexOfRefraction = 1.4;
  brass.toPhysicallyBased();
  brass.physicallyBased().metallic = 1;
  brass.physicallyBased().roughness = 0.3;
  f.materials().add(brass);
  const steel = new raw.Material();
  steel.name = "Steel";
  steel.diffuseColor = { r: 120, g: 125, b: 130, a: 255 };
  steel.emissionColor = { r: 10, g: 0, b: 0, a: 255 };
  steel.fresnelReflections = true;
  f.materials().add(steel);
  for (const [i, name] of ["BrassLayer", "SteelLayer"].entries()) {
    const layer = new raw.Layer();
    layer.name = name;
    layer.color = { r: 0, g: 0, b: 0, a: 255 };
    f.layers().add(layer);
    const a = new raw.ObjectAttributes();
    a.layerIndex = i;
    a.materialIndex = i;
    a.materialSource = raw.ObjectMaterialSource.MaterialFromObject;
    f.objects().addBrep(raw.Brep.createFromBoundingBox(new raw.BoundingBox([i * 20, 0, 0], [i * 20 + 10, 10, 10])), a);
  }
  return { bytes: new Uint8Array(f.toByteArray()), brass: brass.diffuseColor, steel: steel.diffuseColor };
}

describe("⛔ a 3DM material exported to DXF: what DXF holds arrives, the rest is REPORTED by name", () => {
  it("⛔ REPORTS the physically based half, the emission colour and Fresnel — by name", () => {
    const { out } = throughDxf(syntheticModel().bytes);
    const report = out.report.degraded.join("\n");
    expect(report).toContain("Materials were written without what a DXF file cannot hold");
    expect(report).toContain("the physically based settings");
    expect(report).toContain("the emission color");
    expect(report).toContain("Fresnel reflections");
  });

  it("⛔ what DXF CAN hold arrives as the SOURCE held it — colours, gloss, opacity, refraction", () => {
    const { bytes, brass, steel } = syntheticModel();
    const { out } = throughDxf(bytes);
    const byName = <T extends { name: string }>(list: readonly T[], n: string): T => list.find((m) => m.name === n)!;
    // Draft's reader, always.
    const back = importDxf(out.text, () => "b" as EntityId);
    const b = byName(back.materials, "Brass");
    expect([b.diffuse.r, b.diffuse.g, b.diffuse.b].map((v) => Math.round(v * 255))).toEqual([brass.r, brass.g, brass.b]);
    expect(b.channels?.diffuse.fromObject, "a 3DM colour is the material's own").toBe(false);
    expect(b.shine, "gloss = shine / 255, and back").toBe(51);
    expect(1 - b.transparency).toBe(0.75);
    expect(b.indexOfRefraction).toBe(1.4);
    expect(b.pbr, "DXF has no PBR half to bring back").toBeUndefined();
    // ezdxf, when here — the values in the FILE, against the source archive.
    const ez = ezdxf(out.text);
    if (ez) {
      expect(ez.materials.Brass!.diffuse_color_method).toBe(1);
      expect(ez.materials.Brass!.diffuse_color_value).toBe(wordOfColor({ r: brass.r / 255, g: brass.g / 255, b: brass.b / 255, a: 1 }));
      expect(ez.materials.Steel!.diffuse_color_value).toBe(wordOfColor({ r: steel.r / 255, g: steel.g / 255, b: steel.b / 255, a: 1 }));
      expect(ez.materials.Brass!.specular_gloss_factor).toBe(51 / 255);
      expect(ez.materials.Brass!.opacity).toBe(0.75);
      expect(ez.materials.Brass!.refraction_index).toBe(1.4);
    }
  });

  it("⛔ each SOLID keeps its own material through the export — its faces name it", () => {
    const { out } = throughDxf(syntheticModel().bytes);
    const back = importDxf(out.text, () => "b" as EntityId);
    const nameOf = (id: string | undefined) => back.materials.find((m) => m.id === id)?.name;
    const solids = back.entities.filter((e) => e.type === "solid");
    expect(solids.map((e) => [e.layerId, nameOf(e.material)]).sort()).toEqual([
      ["BrassLayer", "Brass"],
      ["SteelLayer", "Steel"],
    ]);
    const ez = ezdxf(out.text);
    if (ez) {
      const faces = ez.entities.filter((e) => e.layer === "BrassLayer");
      expect(faces.length).toBeGreaterThan(0);
      expect(new Set(faces.map((e) => e.material))).toEqual(new Set(["Brass"]));
    }
  });
});

const LOGO = corpusPath("mcneel-samples/v6_rhino_logo.3dm");

withPrivate([LOGO]).describe("⛔ the logo sample through DXF — five materials called White", () => {
  it("⚠ gives them distinct names, REPORTS that, and each solid still names its own", () => {
    const { reopened, out } = throughDxf(new Uint8Array(readFileSync(LOGO)));
    expect(out.report.degraded.join("\n")).toContain("White (2)");
    const back = importDxf(out.text, () => "b" as EntityId);
    // The source's per-object assignment, by the NAME each got on the way out.
    const names = new Map(reopened.materials().map((m, i) => [m.id, i]));
    const exportedName = (i: number): string => {
      const base = reopened.materials()[i]!.name;
      const earlier = reopened.materials().slice(0, i).filter((m) => m.name === base).length;
      return earlier ? `${base} (${earlier + 1})` : base;
    };
    const want = [...reopened.modelSpace().all()]
      .filter((e) => e.type === "solid")
      .map((e) => exportedName(names.get(e.material!)!))
      .sort();
    const got = back.entities
      .filter((e) => e.type === "solid")
      .map((e) => back.materials.find((m) => m.id === e.material)!.name)
      .sort();
    expect(got).toEqual(want);
    expect(new Set(got).size, "six solids, six different materials").toBe(6);
  });
});
