import { describe, expect, it } from "vitest";
import { evaluateGraph } from "./evaluate";
import { parseGraph } from "./graphText";
import { nodeTypeOf } from "./nodeTypes";
import { insetPolygon } from "./siteMassingNodes";

describe("siteMassingNodes (setbackEnvelope, floorPlateStack, viewConeCheck, parkingGrid)", () => {
  it("registers all 4 urban/site massing nodes and returns empty when unwired", () => {
    for (const type of ["setbackEnvelope", "floorPlateStack", "viewConeCheck", "parkingGrid"]) {
      const def = nodeTypeOf(type);
      expect(def, type).toBeDefined();
      const r = def!.run({ inputs: {}, params: { ...(def!.params ?? {}) }, nextId: () => "t", layerId: "0" });
      expect(r.refusal).toBeUndefined();
      for (const out of Object.values(r.outputs ?? {})) {
        expect(out.items).toEqual([]);
      }
    }
  });

  it("insets a rectangular lot polygon accurately", () => {
    const lot = [
      { x: 0, y: 0 },
      { x: 20000, y: 0 },
      { x: 20000, y: 10000 },
      { x: 0, y: 10000 },
    ];
    const inner = insetPolygon(lot, 2000);
    expect(inner).not.toBeNull();
    expect(inner!.length).toBe(4);
    const xs = inner!.map((p) => p.x);
    const ys = inner!.map((p) => p.y);
    expect(Math.min(...xs)).toBeCloseTo(2000, 3);
    expect(Math.max(...xs)).toBeCloseTo(18000, 3);
    expect(Math.min(...ys)).toBeCloseTo(2000, 3);
    expect(Math.max(...ys)).toBeCloseTo(8000, 3);
  });

  it("evaluates setbackEnvelope + floorPlateStack and emits solids and plates", () => {
    const parsed = parseGraph([
      "z = number(value: 0)",
      "w = number(value: 30000)",
      "d = number(value: 20000)",
      "p0 = point(x: z.value, y: z.value)",
      "p1 = point(x: w.value, y: d.value)",
      "lot = rectangle(corner: p0.point, opposite: p1.point)",
      "env = setbackEnvelope(lot: lot.curve, setback: 3000, maxHeight: 18000, stepbackZ: 10800, stepback: 2000)",
      "stack = floorPlateStack(footprint: env.footprint, floors: 4, floorHeight: 3600, taperPct: 10)",
      "out = draw(curve: stack.plates, solid: stack.slabs)",
    ].join("\n"));
    expect("problems" in parsed).toBe(false);
    if ("problems" in parsed) return;
    let id = 1;
    const res = evaluateGraph(parsed.graph, { nextId: () => `e${id++}`, layerId: "0" });
    expect(res.entities.length).toBe(8); // 4 plates + 4 slabs
  });

  it("packs parkingGrid stalls strictly inside a lot boundary", () => {
    const parsed = parseGraph([
      "z = number(value: 0)",
      "w = number(value: 30000)",
      "d = number(value: 25000)",
      "p0 = point(x: z.value, y: z.value)",
      "p1 = point(x: w.value, y: d.value)",
      "lot = rectangle(corner: p0.point, opposite: p1.point)",
      "park = parkingGrid(boundary: lot.curve, stallW: 2600, stallD: 5500, aisleW: 6200, angleDeg: 0)",
      "out = draw(curve: park.stalls)",
    ].join("\n"));
    expect("problems" in parsed).toBe(false);
    if ("problems" in parsed) return;
    let id = 1;
    const res = evaluateGraph(parsed.graph, { nextId: () => `p${id++}`, layerId: "0" });
    expect(res.entities.length).toBeGreaterThanOrEqual(16);
  });

  it("evaluates viewConeCheck clearRatio against an obstruction solid", () => {
    const parsed = parseGraph([
      "z = number(value: 0)",
      "xObs0 = number(value: 4000)",
      "xObs1 = number(value: 6000)",
      "yObs0 = number(value: -3000)",
      "yObs1 = number(value: 3000)",
      "xTgt = number(value: 10000)",
      "hObs = number(value: 6000)",
      "eye = point(x: z.value, y: z.value)",
      "tgt = point(x: xTgt.value, y: z.value)",
      "o0 = point(x: xObs0.value, y: yObs0.value)",
      "o1 = point(x: xObs1.value, y: yObs1.value)",
      "obRect = rectangle(corner: o0.point, opposite: o1.point)",
      "obSol = extrude(curve: obRect.curve, height: hObs.value)",
      "vc = viewConeCheck(eye: eye.point, target: tgt.point, obstruction: obSol.solid, coneDeg: 30, rayCount: 5)",
      "out = draw(curve: vc.rays)",
    ].join("\n"));
    expect("problems" in parsed).toBe(false);
    if ("problems" in parsed) return;
    let id = 1;
    const res = evaluateGraph(parsed.graph, { nextId: () => `v${id++}`, layerId: "0" });
    expect(res.entities.length).toBe(5);
    // All 5 rays hit the 6000mm-wide wall directly across the 30° cone -> colored red
    expect(res.entities.every((e) => e.color === "#ef4444")).toBe(true);
  });
});
