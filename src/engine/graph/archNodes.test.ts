import { describe, expect, it } from "vitest";
import { evaluateGraph } from "./evaluate";
import { nodeTypeOf, NODE_TYPES } from "./nodeTypes";
import type { Entity } from "../scene/entity";

function runGraph(codeNodes: Parameters<typeof evaluateGraph>[0]) {
  let seq = 1;
  return evaluateGraph(codeNodes, { nextId: () => `e${seq++}`, layerId: "0" });
}

describe("computational architecture & BIM-bridge nodes", () => {
  it("registers all 11 arch nodes bringing NODE_TYPES to 90 (with env, fab, site, struct, facade, civil, solar & theater nodes)", () => {
    for (const name of [
      "remap",
      "attractor",
      "subdividePanel",
      "twist",
      "bimWallFromCurve",
      "bimFloorFromCurve",
      "bimColumnFromPoint",
      "bimBeamFromCurve",
      "bimRoofFromCurve",
      "bimCurtainWallFromCurve",
      "bimRoomFromCurve",
    ]) {
      expect(nodeTypeOf(name), name).toBeDefined();
    }
    expect(NODE_TYPES.length).toBe(90);
  });

  it("remaps numeric values using parameter defaults and optional clamping", () => {
    const remap = nodeTypeOf("remap")!;
    const out = remap.run({
      inputs: { value: { kind: "number", items: [0, 0.5, 1.5] } },
      params: { inMin: 0, inMax: 1, outMin: 10, outMax: 110, clamp: true },
      nextId: () => "x",
      layerId: "0",
    });
    expect("outputs" in out).toBe(true);
    if ("outputs" in out) {
      expect(out.outputs?.value?.items).toEqual([10, 60, 110]);
    }
  });

  it("subdivides a facade grid and scales panels with an attractor", () => {
    const res = runGraph({
      nodes: [
        { id: "n0", type: "number", params: { value: 0 } },
        { id: "tx", type: "number", params: { value: 2000 } },
        { id: "ty", type: "number", params: { value: 1000 } },
        { id: "p0", type: "point", params: {} },
        { id: "t0", type: "point", params: {} },
        {
          id: "g",
          type: "subdividePanel",
          params: { width: 4000, height: 2000, cols: 4, rows: 2, gap: 20 },
        },
        {
          id: "a",
          type: "attractor",
          params: { minDist: 0, maxDist: 3000, minVal: 0.3, maxVal: 0.9, falloff: 1 },
        },
        { id: "s", type: "scale", params: {} },
        { id: "d", type: "draw", params: {} },
      ],
      wires: [
        { from: { node: "n0", socket: "value" }, to: { node: "p0", socket: "x" } },
        { from: { node: "n0", socket: "value" }, to: { node: "p0", socket: "y" } },
        { from: { node: "tx", socket: "value" }, to: { node: "t0", socket: "x" } },
        { from: { node: "ty", socket: "value" }, to: { node: "t0", socket: "y" } },
        { from: { node: "p0", socket: "point" }, to: { node: "g", socket: "corner" } },
        { from: { node: "g", socket: "center" }, to: { node: "a", socket: "point" } },
        { from: { node: "t0", socket: "point" }, to: { node: "a", socket: "target" } },
        { from: { node: "g", socket: "curve" }, to: { node: "s", socket: "curve" } },
        { from: { node: "g", socket: "center" }, to: { node: "s", socket: "centre" } },
        { from: { node: "a", socket: "value" }, to: { node: "s", socket: "factor" } },
        { from: { node: "s", socket: "curve" }, to: { node: "d", socket: "curve" } },
      ],
    });
    expect(res.refusal).toBeNull();
    expect(res.entities).toHaveLength(8);
  });

  it("produces lofted twisted solid, wall strip extrusion, and floor slab extrusion", () => {
    const res = runGraph({
      nodes: [
        { id: "n0", type: "number", params: { value: 0 } },
        { id: "nx", type: "number", params: { value: 1000 } },
        { id: "ny", type: "number", params: { value: 800 } },
        { id: "p0", type: "point", params: {} },
        { id: "p1", type: "point", params: {} },
        { id: "rect", type: "rectangle", params: {} },
        { id: "tw", type: "twist", params: { height: 2400, angle: 60, segments: 6 } },
        { id: "ln", type: "line", params: {} },
        { id: "wall", type: "bimWallFromCurve", params: { height: 3000, thickness: 200 } },
        { id: "floor", type: "bimFloorFromCurve", params: { thickness: 250, elevation: 0 } },
        { id: "d1", type: "draw", params: {} },
        { id: "d2", type: "draw", params: {} },
        { id: "d3", type: "draw", params: {} },
      ],
      wires: [
        { from: { node: "n0", socket: "value" }, to: { node: "p0", socket: "x" } },
        { from: { node: "n0", socket: "value" }, to: { node: "p0", socket: "y" } },
        { from: { node: "nx", socket: "value" }, to: { node: "p1", socket: "x" } },
        { from: { node: "ny", socket: "value" }, to: { node: "p1", socket: "y" } },
        { from: { node: "p0", socket: "point" }, to: { node: "rect", socket: "corner" } },
        { from: { node: "p1", socket: "point" }, to: { node: "rect", socket: "opposite" } },
        { from: { node: "rect", socket: "curve" }, to: { node: "tw", socket: "curve" } },
        { from: { node: "tw", socket: "solid" }, to: { node: "d1", socket: "solid" } },
        { from: { node: "p0", socket: "point" }, to: { node: "ln", socket: "start" } },
        { from: { node: "p1", socket: "point" }, to: { node: "ln", socket: "end" } },
        { from: { node: "ln", socket: "curve" }, to: { node: "wall", socket: "curve" } },
        { from: { node: "wall", socket: "solid" }, to: { node: "d2", socket: "solid" } },
        { from: { node: "rect", socket: "curve" }, to: { node: "floor", socket: "curve" } },
        { from: { node: "floor", socket: "solid" }, to: { node: "d3", socket: "solid" } },
      ],
    });
    expect(res.refusal).toBeNull();
    const solids = res.entities.filter((e): e is Extract<Entity, { type: "solid" }> => e.type === "solid");
    expect(solids).toHaveLength(3);
    expect(solids.some((s) => s.primitive.kind === "loft" && s.primitive.sections.length === 7)).toBe(true);
    expect(solids.filter((s) => s.primitive.kind === "extrusion")).toHaveLength(2);
    expect(res.nodeStats?.tw).toEqual({ count: 1, kind: "solid" });
  });

  it("produces column and beam extrusion solids from bimColumnFromPoint and bimBeamFromCurve", () => {
    const res = runGraph({
      nodes: [
        { id: "n0", type: "number", params: { value: 0 } },
        { id: "nx", type: "number", params: { value: 5000 } },
        { id: "p0", type: "point", params: {} },
        { id: "p1", type: "point", params: {} },
        { id: "ln", type: "line", params: {} },
        { id: "col", type: "bimColumnFromPoint", params: { width: 400, depth: 400, height: 3200 } },
        { id: "bm", type: "bimBeamFromCurve", params: { width: 300, depth: 500, elevation: 3200 } },
        { id: "dc", type: "draw", params: {} },
        { id: "db", type: "draw", params: {} },
      ],
      wires: [
        { from: { node: "n0", socket: "value" }, to: { node: "p0", socket: "x" } },
        { from: { node: "n0", socket: "value" }, to: { node: "p0", socket: "y" } },
        { from: { node: "nx", socket: "value" }, to: { node: "p1", socket: "x" } },
        { from: { node: "n0", socket: "value" }, to: { node: "p1", socket: "y" } },
        { from: { node: "p0", socket: "point" }, to: { node: "col", socket: "point" } },
        { from: { node: "p0", socket: "point" }, to: { node: "ln", socket: "start" } },
        { from: { node: "p1", socket: "point" }, to: { node: "ln", socket: "end" } },
        { from: { node: "ln", socket: "curve" }, to: { node: "bm", socket: "curve" } },
        { from: { node: "col", socket: "solid" }, to: { node: "dc", socket: "solid" } },
        { from: { node: "bm", socket: "solid" }, to: { node: "db", socket: "solid" } },
      ],
    });
    expect(res.refusal).toBeNull();
    const solids = res.entities.filter((e): e is Extract<Entity, { type: "solid" }> => e.type === "solid");
    expect(solids).toHaveLength(2);
    expect(res.nodeStats?.col).toEqual({ count: 1, kind: "solid" });
    expect(res.nodeStats?.bm).toEqual({ count: 1, kind: "solid" });
  });

  it("produces roof extrusion, curtain wall strip, and room centroid/area for Wave v4 BIM nodes", () => {
    const res = runGraph({
      nodes: [
        { id: "n0", type: "number", params: { value: 0 } },
        { id: "nx", type: "number", params: { value: 6000 } },
        { id: "ny", type: "number", params: { value: 4000 } },
        { id: "p0", type: "point", params: {} },
        { id: "p1", type: "point", params: {} },
        { id: "rect", type: "rectangle", params: {} },
        { id: "ln", type: "line", params: {} },
        { id: "rf", type: "bimRoofFromCurve", params: { slope: 20, overhang: 400, thickness: 250, elevation: 3200 } },
        { id: "cw", type: "bimCurtainWallFromCurve", params: { height: 3200, spacing: 1500, thickness: 120 } },
        { id: "rm", type: "bimRoomFromCurve", params: { name: "Studio", number: "201" } },
        { id: "dr", type: "draw", params: {} },
        { id: "dcw", type: "draw", params: {} },
      ],
      wires: [
        { from: { node: "n0", socket: "value" }, to: { node: "p0", socket: "x" } },
        { from: { node: "n0", socket: "value" }, to: { node: "p0", socket: "y" } },
        { from: { node: "nx", socket: "value" }, to: { node: "p1", socket: "x" } },
        { from: { node: "ny", socket: "value" }, to: { node: "p1", socket: "y" } },
        { from: { node: "p0", socket: "point" }, to: { node: "rect", socket: "corner" } },
        { from: { node: "p1", socket: "point" }, to: { node: "rect", socket: "opposite" } },
        { from: { node: "p0", socket: "point" }, to: { node: "ln", socket: "start" } },
        { from: { node: "p1", socket: "point" }, to: { node: "ln", socket: "end" } },
        { from: { node: "rect", socket: "curve" }, to: { node: "rf", socket: "curve" } },
        { from: { node: "ln", socket: "curve" }, to: { node: "cw", socket: "curve" } },
        { from: { node: "rect", socket: "curve" }, to: { node: "rm", socket: "curve" } },
        { from: { node: "rf", socket: "solid" }, to: { node: "dr", socket: "solid" } },
        { from: { node: "cw", socket: "solid" }, to: { node: "dcw", socket: "solid" } },
      ],
    });
    expect(res.refusal).toBeNull();
    expect(res.entities).toHaveLength(2);
    expect(res.nodeStats?.rf).toEqual({ count: 1, kind: "solid" });
    expect(res.nodeStats?.cw).toEqual({ count: 1, kind: "solid" });
    expect(res.nodeStats?.rm).toEqual({ count: 1, kind: "point" });
  });
});
