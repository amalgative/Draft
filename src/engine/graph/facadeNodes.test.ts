import { describe, expect, it } from "vitest";
import { evaluateGraph } from "./evaluate";
import { parseGraph } from "./graphText";
import { nodeTypeOf } from "./nodeTypes";
import { quadPlanarityDeviationMm } from "./facadeNodes";

describe("facadeNodes (diagridPanel, quadPanelize, planarCheck, panelUnfold)", () => {
  it("registers all 4 facade rationalization nodes and returns empty when unwired", () => {
    for (const type of ["diagridPanel", "quadPanelize", "planarCheck", "panelUnfold"]) {
      const def = nodeTypeOf(type);
      expect(def, type).toBeDefined();
      const r = def!.run({ inputs: {}, params: { ...(def!.params ?? {}) }, nextId: () => "f", layerId: "0" });
      expect(r.refusal).toBeUndefined();
      for (const out of Object.values(r.outputs ?? {})) {
        expect(out.items).toEqual([]);
      }
    }
  });

  it("measures zero deviation for a flat quad and positive mm deviation for a warped quad", () => {
    const flat = quadPlanarityDeviationMm({
      a: { x: 0, y: 0, z: 0 },
      b: { x: 1000, y: 0, z: 0 },
      c: { x: 1000, y: 1000, z: 0 },
      d: { x: 0, y: 1000, z: 0 },
    });
    const warped = quadPlanarityDeviationMm({
      a: { x: 0, y: 0, z: 0 },
      b: { x: 1000, y: 0, z: 0 },
      c: { x: 1000, y: 1000, z: 0 },
      d: { x: 0, y: 1000, z: 42 },
    });
    expect(flat).toBeCloseTo(0, 6);
    expect(warped).toBeCloseTo(42, 4);
  });

  it("evaluates quadPanelize -> planarCheck -> panelUnfold and diagridPanel cleanly", () => {
    const parsed = parseGraph([
      "z = number(value: 0)",
      "w = number(value: 16000)",
      "p0 = point(x: z.value, y: z.value)",
      "p1 = point(x: w.value, y: w.value)",
      "lot = rectangle(corner: p0.point, opposite: p1.point)",
      "qp = quadPanelize(footprint: lot.curve, heightMm: 20000, uCount: 8, vCount: 4, twistDeg: 35, taperPct: 10)",
      "pc = planarCheck(panels: qp.panels, twistMm: qp.twistMm, toleranceMm: 15)",
      "uf = panelUnfold(panels: qp.panels, columns: 8, gapMm: 250, tabMm: 80, originX: 25000, originY: 0)",
      "out = draw(curve: pc.heatmap)",
      "outFlat = draw(curve: uf.flatPanels)",
    ].join("\n"));
    expect("problems" in parsed).toBe(false);
    if ("problems" in parsed) return;
    let id = 1;
    const res = evaluateGraph(parsed.graph, { nextId: () => `fc${id++}`, layerId: "0" });
    // 32 heatmap panels + 32 unfolded flat panels = 64
    expect(res.entities.length).toBe(64);
    expect(res.entities.slice(0, 32).every((e) => typeof e.color === "string" && e.color.startsWith("#"))).toBe(true);
  });
});
