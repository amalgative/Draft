import { describe, expect, it } from "vitest";
import { evaluateGraph } from "./evaluate";
import { parseGraph } from "./graphText";
import { nodeTypeOf } from "./nodeTypes";
import { utilizationRgb } from "./structAnalysisNodes";

describe("structAnalysisNodes (supportPoint, pointLoad, frameAnalyze, beamUtilization)", () => {
  it("registers all 4 structural analysis nodes and returns empty when unwired", () => {
    for (const type of ["supportPoint", "pointLoad", "frameAnalyze", "beamUtilization"]) {
      const def = nodeTypeOf(type);
      expect(def, type).toBeDefined();
      const r = def!.run({ inputs: {}, params: { ...(def!.params ?? {}) }, nextId: () => "s", layerId: "0" });
      expect(r.refusal).toBeUndefined();
      for (const out of Object.values(r.outputs ?? {})) {
        expect(out.items).toEqual([]);
      }
    }
  });

  it("maps utilization ratio to green -> amber -> red ramp", () => {
    const low = utilizationRgb(0.1);
    const high = utilizationRgb(1.0);
    expect(low.g).toBeGreaterThan(low.r);
    expect(high.r).toBeGreaterThan(high.g);
  });

  it("solves a structural bay frame and emits utilization heatmap curves and 3D tubes", () => {
    const parsed = parseGraph([
      "z = number(value: 0)",
      "span = number(value: 8000)",
      "bayD = number(value: 5000)",
      "p0 = point(x: z.value, y: z.value)",
      "p1 = point(x: span.value, y: z.value)",
      "p2 = point(x: span.value, y: bayD.value)",
      "bay = rectangle(corner: p0.point, opposite: p2.point)",
      "sup = supportPoint(point: p0.point, fixity: \"pinned\")",
      "load = pointLoad(point: p1.point, fzKn: -60)",
      "fea = frameAnalyze(members: bay.curve, supports: sup.support, loadAt: load.at, loadKn: load.loadKn, material: \"steel\", depthMm: 300, widthMm: 150, uniformLoadKnM: 12)",
      "heat = beamUtilization(members: bay.curve, utilizationPct: fea.utilizationPct, sectionMm: 180, limitPct: 100)",
      "out = draw(curve: heat.heatmap, solid: heat.tubes)",
    ].join("\n"));
    expect("problems" in parsed).toBe(false);
    if ("problems" in parsed) return;
    let id = 1;
    const res = evaluateGraph(parsed.graph, { nextId: () => `f${id++}`, layerId: "0" });
    // 4 rectangle edges -> 4 heatmap lines + 4 3D tube solids
    expect(res.entities.length).toBe(8);
    expect(res.entities.every((e) => typeof e.color === "string" && e.color.startsWith("#"))).toBe(true);
  });
});
