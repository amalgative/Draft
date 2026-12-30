import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { defaultLayers } from "../scene/layer";
import { evaluateGraph } from "./evaluate";
import { nodeTypeOf } from "./nodeTypes";
import { falseColorRampHex } from "./envAnalysisNodes";
import { computeGraphMetrics, runGoalSeekOptimizer } from "./designOptions";

function run(graph: Parameters<typeof evaluateGraph>[0]) {
  let seq = 1;
  return evaluateGraph(graph, { nextId: () => `env_${seq++}`, layerId: "0" });
}

describe("environmental, solar/daylight, and embodied-carbon analysis nodes", () => {
  it("registers all 4 environmental analysis nodes", () => {
    for (const id of ["solarIrradiance", "daylightFactor", "shadowHours", "embodiedCarbonKg"]) {
      expect(nodeTypeOf(id), id).toBeDefined();
    }
    expect(falseColorRampHex(0)).toBe("#2563eb");
    expect(falseColorRampHex(1)).toBe("#ef4444");
  });

  it("computes solar irradiance heatmap colors, daylight factor, and shadow hours against an obstruction", () => {
    const res = run({
      nodes: [
        { id: "n0", type: "number", params: { value: 0 } },
        { id: "nx", type: "number", params: { value: 6000 } },
        { id: "ny", type: "number", params: { value: 4000 } },
        { id: "oy", type: "number", params: { value: -2000 } },
        { id: "p0", type: "point", params: {} },
        { id: "p1", type: "point", params: {} },
        { id: "po0", type: "point", params: {} },
        { id: "po1", type: "point", params: {} },
        { id: "rect", type: "rectangle", params: {} },
        { id: "obs", type: "line", params: {} },
        { id: "sol", type: "solarIrradiance", params: { latitude: 37.77, month: 6, day: 21 } },
        { id: "df", type: "daylightFactor", params: { glazingRatio: 0.3 } },
        { id: "sh", type: "shadowHours", params: { latitude: 37.77, month: 12, day: 21, obstacleHeight: 15000 } },
        { id: "shOpen", type: "shadowHours", params: { latitude: 37.77, month: 12, day: 21, obstacleHeight: 15000 } },
        { id: "dh", type: "draw", params: {} },
      ],
      wires: [
        { from: { node: "n0", socket: "value" }, to: { node: "p0", socket: "x" } },
        { from: { node: "n0", socket: "value" }, to: { node: "p0", socket: "y" } },
        { from: { node: "nx", socket: "value" }, to: { node: "p1", socket: "x" } },
        { from: { node: "ny", socket: "value" }, to: { node: "p1", socket: "y" } },
        { from: { node: "n0", socket: "value" }, to: { node: "po0", socket: "x" } },
        { from: { node: "oy", socket: "value" }, to: { node: "po0", socket: "y" } },
        { from: { node: "nx", socket: "value" }, to: { node: "po1", socket: "x" } },
        { from: { node: "oy", socket: "value" }, to: { node: "po1", socket: "y" } },
        { from: { node: "p0", socket: "point" }, to: { node: "rect", socket: "corner" } },
        { from: { node: "p1", socket: "point" }, to: { node: "rect", socket: "opposite" } },
        { from: { node: "po0", socket: "point" }, to: { node: "obs", socket: "start" } },
        { from: { node: "po1", socket: "point" }, to: { node: "obs", socket: "end" } },
        { from: { node: "rect", socket: "curve" }, to: { node: "sol", socket: "curve" } },
        { from: { node: "sol", socket: "heatmap" }, to: { node: "dh", socket: "curve" } },
        { from: { node: "rect", socket: "curve" }, to: { node: "df", socket: "room" } },
        { from: { node: "p0", socket: "point" }, to: { node: "sh", socket: "point" } },
        { from: { node: "obs", socket: "curve" }, to: { node: "sh", socket: "obstruction" } },
        { from: { node: "p0", socket: "point" }, to: { node: "shOpen", socket: "point" } },
      ],
    });
    expect(res.refusal).toBeNull();
    expect(res.entities).toHaveLength(1);
    expect(String(res.entities[0]!.color).startsWith("#")).toBe(true);
    expect(res.nodeStats?.sol).toEqual({ count: 1, kind: "number" });
    expect(res.nodeStats?.df).toEqual({ count: 1, kind: "number" });
    expect(res.nodeStats?.sh).toEqual({ count: 1, kind: "number" });
  });

  it("scores concrete higher embodied carbon than timber and integrates with goal-seeking optimizer", () => {
    const makeDrawing = (material: string) => {
      const d = new Drawing("c-" + material, material);
      d.setLayers(defaultLayers());
      d.setNodeGraph({
        nodes: [
          { id: "x0", type: "number", params: { value: 0 }, locked: true },
          { id: "y0", type: "number", params: { value: 0 }, locked: true },
          { id: "w", type: "number", params: { value: 4000 } },
          { id: "l", type: "number", params: { value: 3000 } },
          { id: "h", type: "number", params: { value: 3000 }, locked: true },
          { id: "p0", type: "point", params: {} },
          { id: "p1", type: "point", params: {} },
          { id: "rect", type: "rectangle", params: {} },
          { id: "ext", type: "extrude", params: {} },
          { id: "carb", type: "embodiedCarbonKg", params: { material } },
          { id: "d", type: "draw", params: {} },
        ],
        wires: [
          { from: { node: "x0", socket: "value" }, to: { node: "p0", socket: "x" } },
          { from: { node: "y0", socket: "value" }, to: { node: "p0", socket: "y" } },
          { from: { node: "w", socket: "value" }, to: { node: "p1", socket: "x" } },
          { from: { node: "l", socket: "value" }, to: { node: "p1", socket: "y" } },
          { from: { node: "p0", socket: "point" }, to: { node: "rect", socket: "corner" } },
          { from: { node: "p1", socket: "point" }, to: { node: "rect", socket: "opposite" } },
          { from: { node: "rect", socket: "curve" }, to: { node: "ext", socket: "curve" } },
          { from: { node: "h", socket: "value" }, to: { node: "ext", socket: "height" } },
          { from: { node: "ext", socket: "solid" }, to: { node: "carb", socket: "solid" } },
          { from: { node: "ext", socket: "solid" }, to: { node: "d", socket: "solid" } },
        ],
      });
      return d;
    };

    const conc = makeDrawing("concrete");
    const timb = makeDrawing("timber");
    const mConc = computeGraphMetrics(conc.nodeGraph(), { layerId: "0" });
    const mTimb = computeGraphMetrics(timb.nodeGraph(), { layerId: "0" });
    expect(mConc.embodiedCarbonKg).toBeGreaterThan(mTimb.embodiedCarbonKg);

    const opt = runGoalSeekOptimizer(conc, { metric: "embodiedCarbonKg", mode: "minimize", evaluations: 16 });
    expect(opt.saved.length).toBeGreaterThan(0);
    expect(opt.saved[0]!.metrics.embodiedCarbonKg).toBeLessThan(mConc.embodiedCarbonKg);
  });
});
