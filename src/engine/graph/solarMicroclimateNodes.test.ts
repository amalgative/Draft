import { describe, expect, it } from "vitest";
import { parseGraph } from "./graphText";
import { evaluateGraph } from "./evaluate";
import { nodeTypeOf } from "./nodeTypes";

describe("Solar PV & Microclimate Node Graph Nodes (82 -> 86)", () => {
  it("evaluates pvArrayLayout, pvYieldAnnual, windRoseComfort, and utciThermalMap", () => {
    for (const name of ["pvArrayLayout", "pvYieldAnnual", "windRoseComfort", "utciThermalMap"]) {
      expect(nodeTypeOf(name), name).toBeDefined();
    }

    const parsed = parseGraph([
      "z = number(value: 0) @ 20,10",
      "w = number(value: 18000) @ 20,60",
      "d = number(value: 12000) @ 20,110",
      "tilt = number(value: 25) @ 20,160",
      "p0 = point(x: z.value, y: z.value) @ 140,30",
      "p1 = point(x: w.value, y: d.value) @ 140,90",
      "rect = rectangle(corner: p0.point, opposite: p1.point) @ 260,60",
      "pv = pvArrayLayout(boundary: rect.curve, tiltDeg: tilt.value, latitudeDeg: 35, setbackMm: 600) @ 420,40",
      "yld = pvYieldAnnual(capacityKw: pv.capacityKw, tiltDeg: tilt.value, demandKwhYr: 25000) @ 640,40",
      "wind = windRoseComfort(footprint: rect.curve, windSpeedMs: 6, towerHeightM: 24) @ 420,220",
      "utci = utciThermalMap(site: rect.curve, airTempC: 31, shadePct: 50, gridDivs: 4) @ 420,400",
      "outPv = draw(curve: pv.modules, solid: pv.solids) @ 860,40",
      "outWind = draw(curve: wind.zones) @ 640,220",
      "outUtci = draw(curve: utci.cells) @ 640,400",
    ].join("\n"));
    expect("problems" in parsed).toBe(false);
    if ("problems" in parsed) return;

    let seq = 1;
    const evalRes = evaluateGraph(parsed.graph, { layerId: "0", nextId: () => "g-" + String(seq++) });
    expect(evalRes.entities.length).toBeGreaterThan(20);
  });
});
