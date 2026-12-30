// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { defaultLayers } from "../scene/layer";
import {
  applyDesignOptionGraph,
  computeGraphMetrics,
  deleteDesignOption,
  formatDesignOptionsCsv,
  listDesignOptions,
  runGoalSeekOptimizer,
  runParetoExplorer,
  saveParetoCandidateAsOption,
  snapshotDesignOption,
} from "./designOptions";

beforeEach(() => {
  localStorage.clear();
});

describe("parametric design options", () => {
  it("snapshots number params and metrics, applies while respecting [locked], and deletes cleanly", () => {
    const drawing = new Drawing("opt-doc", "Options");
    drawing.setLayers(defaultLayers());
    drawing.setNodeGraph({
      nodes: [
        { id: "n1", type: "number", params: { value: 100 } },
        { id: "n2", type: "number", params: { value: 50 }, locked: true },
        { id: "p0", type: "point", params: {} },
        { id: "p1", type: "point", params: {} },
        { id: "ln", type: "line", params: {} },
        { id: "d", type: "draw", params: {} },
      ],
      wires: [
        { from: { node: "n1", socket: "value" }, to: { node: "p1", socket: "x" } },
        { from: { node: "n2", socket: "value" }, to: { node: "p1", socket: "y" } },
        { from: { node: "n2", socket: "value" }, to: { node: "p0", socket: "x" } },
        { from: { node: "n2", socket: "value" }, to: { node: "p0", socket: "y" } },
        { from: { node: "p0", socket: "point" }, to: { node: "ln", socket: "start" } },
        { from: { node: "p1", socket: "point" }, to: { node: "ln", socket: "end" } },
        { from: { node: "ln", socket: "curve" }, to: { node: "d", socket: "curve" } },
      ],
    });

    const optA = snapshotDesignOption(drawing);
    expect(optA?.name).toBe("Option A");
    expect(optA?.metrics.entities).toBe(1);
    expect(listDesignOptions(drawing)).toHaveLength(1);

    const modified = {
      ...drawing.nodeGraph(),
      nodes: drawing.nodeGraph().nodes.map((n) =>
        n.id === "n1" ? { ...n, params: { value: 400 } } : n.id === "n2" ? { ...n, params: { value: 99 } } : n,
      ),
    };
    const restored = applyDesignOptionGraph(modified, optA!);
    expect(restored.nodes.find((n) => n.id === "n1")?.params.value).toBe(100);
    // Locked node n2 stays untouched
    expect(restored.nodes.find((n) => n.id === "n2")?.params.value).toBe(99);

    deleteDesignOption(drawing, optA!.id);
    expect(listDesignOptions(drawing)).toHaveLength(0);
  });

  it("computes m2/m3 metrics, exports CSV, and runs goal-seeking optimizer respecting [locked] nodes", () => {
    const drawing = new Drawing("opt-doc-2", "Optimize");
    drawing.setLayers(defaultLayers());
    drawing.setNodeGraph({
      nodes: [
        { id: "x0", type: "number", params: { value: 0 }, locked: true },
        { id: "y0", type: "number", params: { value: 0 }, locked: true },
        { id: "w", type: "number", params: { value: 4000 } },
        { id: "h", type: "number", params: { value: 3000 } },
        { id: "hz", type: "number", params: { value: 3000 }, locked: true },
        { id: "p0", type: "point", params: {} },
        { id: "p1", type: "point", params: {} },
        { id: "rect", type: "rectangle", params: {} },
        { id: "ext", type: "extrude", params: {} },
        { id: "d", type: "draw", params: {} },
      ],
      wires: [
        { from: { node: "x0", socket: "value" }, to: { node: "p0", socket: "x" } },
        { from: { node: "y0", socket: "value" }, to: { node: "p0", socket: "y" } },
        { from: { node: "w", socket: "value" }, to: { node: "p1", socket: "x" } },
        { from: { node: "h", socket: "value" }, to: { node: "p1", socket: "y" } },
        { from: { node: "p0", socket: "point" }, to: { node: "rect", socket: "corner" } },
        { from: { node: "p1", socket: "point" }, to: { node: "rect", socket: "opposite" } },
        { from: { node: "rect", socket: "curve" }, to: { node: "ext", socket: "curve" } },
        { from: { node: "hz", socket: "value" }, to: { node: "ext", socket: "height" } },
        { from: { node: "ext", socket: "solid" }, to: { node: "d", socket: "solid" } },
      ],
    });

    const metrics = computeGraphMetrics(drawing.nodeGraph(), { layerId: "0" });
    expect(metrics.floorAreaM2).toBeCloseTo(12, 2);
    expect(metrics.volumeM3).toBeCloseTo(36, 2);
    expect(metrics.facadeToFloorRatio).toBeGreaterThan(1);

    const opt = runGoalSeekOptimizer(drawing, { metric: "floorAreaM2", mode: "maximize", evaluations: 24 });
    expect(opt.saved.length).toBeGreaterThan(0);
    expect(opt.saved.length).toBeLessThanOrEqual(3);
    expect(opt.saved[0]!.metrics.floorAreaM2).toBeGreaterThan(metrics.floorAreaM2);
    expect(opt.saved[0]!.numberParams.x0).toBe(0);
    expect(opt.saved[0]!.numberParams.y0).toBe(0);

    const csv = formatDesignOptionsCsv(listDesignOptions(drawing));
    expect(csv.split("\n")[0]).toBe(
      "Option,Entities,Curves,Solids,FloorAreaM2,EnvelopeAreaM2,FacadeToFloorRatio,VolumeM3,SolarKwhM2,DaylightFactorPct,EmbodiedCarbonKg,MaxDeflectionMm,MaxUtilizationPct",
    );
    expect(csv.split("\n").length).toBe(opt.saved.length + 1);

    const pareto = runParetoExplorer(drawing, {
      xGoal: { metric: "floorAreaM2", mode: "maximize" },
      yGoal: { metric: "embodiedCarbonKg", mode: "minimize" },
      evaluations: 24,
    });
    expect(pareto.points.length).toBeGreaterThan(5);
    expect(pareto.frontier.length).toBeGreaterThan(0);
    expect(pareto.frontier.every((p) => p.paretoOptimal)).toBe(true);
    const savedPf = saveParetoCandidateAsOption(drawing, pareto.frontier[0]!, "Trade-off 1");
    expect(savedPf).not.toBeNull();
  });
});
