/**
 * Wall layer structure (§4.2) and location-line alignment (§4.1).
 *
 * **NEW in Build.** The two are one feature: "core face exterior" is meaningless without
 * knowing which layers are the core.
 */

import { describe, expect, it } from "vitest";
import {
  boundaryOffsets,
  coreExtent,
  genericStack,
  readAlignment,
  readLayers,
  totalThickness,
  writeLayers,
  type WallLayer,
} from "./wallType";

/** A cavity wall: brick outer, cavity, block inner, plaster. */
const cavityWall: WallLayer[] = [
  { material: "Brick", thickness: 102.5, function: "finish" },
  { material: "Cavity", thickness: 100, function: "thermal" },
  { material: "Blockwork", thickness: 100, function: "structure" },
  { material: "Plaster", thickness: 12.5, function: "finish" },
];

describe("§4.2: thickness is DERIVED from the stack, never typed", () => {
  it("sums the layers", () => {
    expect(totalThickness(cavityWall)).toBeCloseTo(315);
  });

  it("is zero for an empty stack, which `boundaryOffsets` then refuses", () => {
    expect(totalThickness([])).toBe(0);
    expect(boundaryOffsets([], "wallCentre").refusal).toContain("at least one layer");
  });
});

describe("the core is the span from the FIRST to the LAST structural layer", () => {
  it("measures from the exterior face", () => {
    // Brick 102.5 + cavity 100 = 202.5 before the block starts; the block is 100 thick.
    expect(coreExtent(cavityWall)).toEqual({ from: 202.5, to: 302.5 });
  });

  it("⚠ spans a cavity that sits BETWEEN two structural layers", () => {
    // A twin-leaf wall: both leaves are structural and the cavity is inside the core. Two
    // disjoint cores would give "core face exterior" two answers, so the span is inclusive.
    const twinLeaf: WallLayer[] = [
      { material: "Block", thickness: 100, function: "structure" },
      { material: "Cavity", thickness: 50, function: "thermal" },
      { material: "Block", thickness: 100, function: "structure" },
    ];
    expect(coreExtent(twinLeaf)).toEqual({ from: 0, to: 250 });
  });

  it("is null when nothing is structural", () => {
    expect(coreExtent([{ material: "Ply", thickness: 18, function: "finish" }])).toBeNull();
  });
});

describe("§4.1: the six alignments", () => {
  const offsets = (alignment: Parameters<typeof boundaryOffsets>[1]) =>
    boundaryOffsets(cavityWall, alignment).offsets;

  it("has one boundary more than it has layers", () => {
    expect(offsets("wallCentre")).toHaveLength(cavityWall.length + 1);
  });

  it("puts the wall centre on the line", () => {
    const o = offsets("wallCentre");
    expect(o[0]).toBeCloseTo(157.5);
    expect(o[o.length - 1]).toBeCloseTo(-157.5);
  });

  it("puts the exterior finish face on the line", () => {
    const o = offsets("finishFaceExterior");
    expect(o[0]).toBeCloseTo(0);
    expect(o[o.length - 1]).toBeCloseTo(-315);
  });

  it("puts the interior finish face on the line", () => {
    const o = offsets("finishFaceInterior");
    expect(o[0]).toBeCloseTo(315);
    expect(o[o.length - 1]).toBeCloseTo(0);
  });

  it("puts the core's exterior face on the line", () => {
    // The block's outer face is 202.5 in from the exterior face.
    const o = offsets("coreFaceExterior");
    expect(o[0]).toBeCloseTo(202.5);
    expect(o[2]).toBeCloseTo(0);
  });

  it("puts the core's interior face on the line", () => {
    const o = offsets("coreFaceInterior");
    expect(o[3]).toBeCloseTo(0);
  });

  it("puts the core's centre on the line", () => {
    const o = offsets("coreCentre");
    // Core spans 202.5..302.5, centre at 252.5 from the exterior face.
    expect(o[0]).toBeCloseTo(252.5);
    expect((o[2] + o[3]) / 2).toBeCloseTo(0);
  });

  it("⚠ REFUSES a core alignment on a wall with no structural layer", () => {
    // Falling back to the wall centre silently would put the wall half a thickness from where
    // the drafter asked, and nobody would find it until it was dimensioned. §0.6, invariant 8.
    const noCore: WallLayer[] = [{ material: "Ply", thickness: 18, function: "finish" }];
    const { offsets: o, refusal } = boundaryOffsets(noCore, "coreFaceExterior");
    expect(o).toEqual([]);
    expect(refusal).toContain("no core face to align to");
    // And it says what to do about it.
    expect(refusal).toContain("Give a layer the structure function");
  });

  it("is unaffected by a core alignment when the wall HAS a core", () => {
    expect(boundaryOffsets(cavityWall, "coreCentre").refusal).toBeNull();
  });
});

describe("the layer stack round-trips through a type parameter (B9's seam)", () => {
  it("survives write and read", () => {
    const { layers, dropped } = readLayers(writeLayers(cavityWall));
    expect(dropped).toBe(0);
    expect(layers).toEqual(cavityWall);
  });

  it("⚠ drops a malformed layer per ROW rather than losing the type", () => {
    // The same discipline `.amdr` uses for entities: one bad layer must not cost a wall type.
    const mixed = JSON.stringify([
      { material: "Brick", thickness: 102.5, function: "finish" },
      { material: "Bad", thickness: -5, function: "finish" },
      { material: "Worse", thickness: 100, function: "nonsense" },
      { material: "Block", thickness: 100, function: "structure" },
    ]);
    const { layers, dropped } = readLayers(mixed);
    expect(layers).toHaveLength(2);
    expect(dropped).toBe(2);
  });

  it("treats junk as an absent stack rather than throwing", () => {
    expect(readLayers("not json").layers).toEqual([]);
    expect(readLayers(null).layers).toEqual([]);
    expect(readLayers(42).layers).toEqual([]);
  });

  it("defaults an unknown alignment to the wall centre", () => {
    expect(readAlignment("nonsense")).toBe("wallCentre");
    expect(readAlignment(null)).toBe("wallCentre");
    expect(readAlignment("coreCentre")).toBe("coreCentre");
  });
});

describe("a generic stack stands in for a type nobody has layered yet", () => {
  it("is one structural layer of the given thickness", () => {
    const stack = genericStack(200);
    expect(stack).toHaveLength(1);
    expect(totalThickness(stack)).toBe(200);
    // ⚠ `structure`, so §4.1's core alignments work on an unlayered type rather than refusing.
    expect(stack[0].function).toBe("structure");
  });
});
