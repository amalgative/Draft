import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { defaultLayers } from "../scene/layer";
import { extractParametricBimSpecs, graphHasBimNodes } from "./bimBake";
import { parseGraph } from "./graphText";
import { getGraphRecipe } from "./recipes";
import { loadBimWorkspace } from "../../bim/loader";
import { ensureBimState, getBimState } from "../../bim/state/bimDocumentStore";
import { getBimCanvasHooks } from "../../state/bimCanvasHooks";

describe("parametric BIM bake bridge", () => {
  it("extracts walls, floors, columns, and beams from the structuralBay recipe", () => {
    const recipe = getGraphRecipe("structuralBay")!;
    const parsed = parseGraph(recipe.code);
    expect("problems" in parsed).toBe(false);
    if ("problems" in parsed) return;

    expect(graphHasBimNodes(parsed.graph)).toBe(true);
    const specs = extractParametricBimSpecs(parsed.graph, { layerId: "0" });
    expect(specs.walls).toHaveLength(1);
    expect(specs.floors).toHaveLength(1);
    expect(specs.columns).toHaveLength(1);
    expect(specs.beams).toHaveLength(1);
  });

  it("bakes extracted specs into native .ambd BIM elements and orthogonal grids", async () => {
    await loadBimWorkspace();
    const drawing = new Drawing("bake-1", "Bake");
    drawing.setLayers(defaultLayers());
    ensureBimState(drawing);

    const recipe = getGraphRecipe("structuralBay")!;
    const parsed = parseGraph(recipe.code);
    if ("problems" in parsed) throw new Error("recipe parse failed");
    const specs = extractParametricBimSpecs(parsed.graph, { layerId: "0" });

    const res = getBimCanvasHooks()!.bakeGraphToBim!(drawing, specs);
    expect(res).toEqual({
      walls: 1,
      floors: 1,
      columns: 1,
      beams: 1,
      roofs: 0,
      curtainWalls: 0,
      rooms: 0,
      updated: 0,
      removed: 0,
      refused: 0,
    });

    const model = getBimState(drawing)!.model;
    expect(model.elementsOfCategory("wall")).toHaveLength(1);
    expect(model.elementsOfCategory("floor")).toHaveLength(1);
    expect(model.elementsOfCategory("column")).toHaveLength(1);
    expect(model.elementsOfCategory("beam")).toHaveLength(1);
    expect(model.grids().length).toBeGreaterThanOrEqual(2);
  });

  it("reconciles in place preserving element IDs and tags, prunes stale elements, and bakes roof/curtainWall/room", async () => {
    await loadBimWorkspace();
    const drawing = new Drawing("bake-2", "BakeV2");
    drawing.setLayers(defaultLayers());
    ensureBimState(drawing);
    const bake = getBimCanvasHooks()!.bakeGraphToBim!;

    const first = bake(drawing, {
      walls: [
        { sourceKey: "w1:wall:0:0", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 }, height: 3000, thickness: 200, baseElevation: 0 },
        { sourceKey: "w1:wall:0:1", start: { x: 4000, y: 0 }, end: { x: 4000, y: 3000 }, height: 3000, thickness: 200, baseElevation: 0 },
      ],
      floors: [],
      columns: [],
      beams: [],
      roofs: [
        {
          sourceKey: "r1:roof:0",
          points: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }],
          slope: 15,
          overhang: 450,
          thickness: 250,
          elevation: 3000,
        },
      ],
      curtainWalls: [
        { sourceKey: "cw1:curtainWall:0:0", start: { x: 0, y: 3000 }, end: { x: 4000, y: 3000 }, height: 3000, spacing: 1500, thickness: 120, baseElevation: 0 },
      ],
      rooms: [
        { sourceKey: "rm1:room:0", point: { x: 2000, y: 1500 }, name: "Atelier", number: "101" },
      ],
    });
    expect(first).toEqual({
      walls: 2,
      floors: 0,
      columns: 0,
      beams: 0,
      roofs: 1,
      curtainWalls: 1,
      rooms: 1,
      updated: 0,
      removed: 0,
      refused: 0,
    });

    const model = getBimState(drawing)!.model;
    const origWall = model.elementsOfCategory("wall").find((w) => w.parameters.__graphSource === "w1:wall:0:0")!;
    model.addElement({ ...origWall, parameters: { ...origWall.parameters, tag: "KEEP-TAG" } });

    // Re-bake: wall 0 height changes (updated in place), wall 1 disappears (pruned).
    const second = bake(drawing, {
      walls: [
        { sourceKey: "w1:wall:0:0", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 }, height: 3600, thickness: 200, baseElevation: 0 },
      ],
      floors: [],
      columns: [],
      beams: [],
      roofs: [],
      curtainWalls: [],
      rooms: [],
    });
    expect(second?.walls).toBe(1);
    expect(second?.updated).toBe(1);
    expect(second?.removed).toBe(4); // stale wall 1 + roof + curtainWall + room

    const kept = model.element(origWall.id);
    expect(kept).toBeDefined();
    expect(kept?.parameters.height).toBe(3600);
    expect(kept?.parameters.tag).toBe("KEEP-TAG");
    expect(model.elementsOfCategory("wall")).toHaveLength(1);
    expect(model.elementsOfCategory("roof")).toHaveLength(0);
    expect(model.elementsOfCategory("curtainWall")).toHaveLength(0);
    expect(model.elementsOfCategory("room")).toHaveLength(0);
  });
});
