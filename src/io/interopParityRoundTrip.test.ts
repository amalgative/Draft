import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  makeText,
  type BlockRefEntity,
  type Entity,
  type EntityId,
  type HatchEntity,
} from "../engine/scene/entity";
import type { BlockDefinition } from "../engine/scene/block";
import { attributeValueOf } from "../engine/scene/blockGeometry";
import { newMaterial } from "../engine/scene/materialEdit";
import { makeHatchFields } from "../engine/scene/hatch";
import { insertFcfBlock } from "../engine/gdt/fcf";
import { exportDxf } from "../engine/export/dxf";
import { importDxf } from "./dxfImport";
import { exportDwg } from "./dwgExport";
import { importDwg } from "./dwgImport";
import { acadMaterialDefaults, materialFromAcad } from "./acadMaterial";

function idGen(): () => EntityId {
  let n = 0;
  return () => `ip-${++n}` as EntityId;
}

function hasCodeAttr(blocks: readonly BlockDefinition[], refs: readonly BlockRefEntity[], expected: string): boolean {
  const def = blocks.find((b) => b.name === "PART_TAG" || b.id === "PART_TAG");
  const placeholder = def?.entities.find(
    (e): e is Extract<Entity, { type: "text" }> => e.type === "text" && e.tag === "CODE",
  );
  return refs.some((b) =>
    placeholder ? attributeValueOf(placeholder, b) === expected : b.attributes?.CODE === expected,
  );
}

describe("Track 4 interop parity round-trip (DXF R2000 & DWG)", () => {
  it("preserves materials with textures, gradient hatches, FCF tolerance blocks, and block attributes through DXF R2000 & DWG", () => {
    const nextId = idGen();
    const d = new Drawing("parity", "ParityTest");

    const mat = {
      ...newMaterial("m-oak", "OakTrim"),
      diffuse: { r: 0.55, g: 0.35, b: 0.18, a: 1 },
      shine: 96,
      textures: [
        {
          slot: "diffuse" as const,
          path: "textures/oak.png",
          enabled: true,
          repeat: { u: 2, v: 2 },
          offset: { u: 0, v: 0 },
          rotation: 0,
          blend: 0.85,
        },
      ],
    };
    d.setMaterial(mat);
    const plainMat = materialFromAcad(acadMaterialDefaults("PlainSteel"), new Set(), "dwg");
    d.setMaterial(plainMat);

    const line = { ...makeLine(nextId(), { x: 0, y: 0 }, { x: 100, y: 0 }, "0"), material: mat.id };
    d.add(line);

    const gradHatch: HatchEntity = {
      id: nextId(),
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields(
        [],
        [
          [
            { x: 0, y: 0 },
            { x: 40, y: 0 },
            { x: 40, y: 20 },
            { x: 0, y: 20 },
          ],
        ],
        {
          patternName: "SOLID",
          solidColor: "#1e40af",
          gradient: { kind: "linear", color1: "#1e40af", color2: "#93c5fd", angle: 0.5 },
        },
      ),
    };
    d.add(gradHatch);

    d.setBlock({
      id: "PART_TAG",
      name: "PART_TAG",
      basePoint: { x: 0, y: 0 },
      entities: [
        makeLine(nextId(), { x: -5, y: 0 }, { x: 5, y: 0 }, "0"),
        makeText(nextId(), { x: 0, y: 2 }, "X-00", 2.5, "0", { tag: "CODE" }),
      ],
    });
    const ref: BlockRefEntity = {
      id: nextId(),
      type: "blockref",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      definitionId: "PART_TAG",
      at: { x: 50, y: 25 },
      rotation: 0,
      scale: { x: 1, y: 1 },
      attributes: { CODE: "B-42" },
    };
    d.add(ref);

    insertFcfBlock(
      d,
      {
        rows: [{ symbol: "position", diameter: true, tolerance: "0.05", modifier: "M", datum1: "A" }],
        height: 2.5,
      },
      { x: 80, y: 25 },
      nextId,
    );

    // DXF R2000 round-trip
    const dxfOut = exportDxf(d, "R2000", "millimeters");
    expect(dxfOut.text).toContain("OakTrim");
    const dxfBack = importDxf(dxfOut.text, idGen());
    expect(dxfBack.materials.some((m) => m.name === "OakTrim")).toBe(true);
    expect(dxfBack.materials.some((m) => m.name === "PlainSteel")).toBe(true);
    expect(dxfBack.entities.some((e) => e.type === "hatch")).toBe(true);
    const dxfTags = dxfBack.entities.filter((e): e is BlockRefEntity => e.type === "blockref");
    expect(hasCodeAttr(dxfBack.blocks, dxfTags, "B-42")).toBe(true);
    expect(dxfBack.blocks.some((b) => b.name.includes("GDT_FCF"))).toBe(true);

    // DWG round-trip
    const dwgOut = exportDwg(d);
    expect(dwgOut.bytes).toBeTruthy();
    expect(dwgOut.materialsNotWritten).toBeGreaterThanOrEqual(1);
    expect(dwgOut.materialLosses.size).toBeGreaterThan(0);
    const dwgBack = importDwg(dwgOut.bytes!, idGen());
    expect(dwgBack).not.toBeNull();
    expect(dwgBack!.materials.some((m) => m.name === "PlainSteel")).toBe(true);
    expect(dwgBack!.entities.some((e) => e.type === "hatch")).toBe(true);
    const dwgTags = dwgBack!.entities.filter((e): e is BlockRefEntity => e.type === "blockref");
    expect(hasCodeAttr(dwgBack!.blocks, dwgTags, "B-42")).toBe(true);
    expect(dwgBack!.blocks.some((b) => b.name.includes("GDT_FCF"))).toBe(true);
  });
});
