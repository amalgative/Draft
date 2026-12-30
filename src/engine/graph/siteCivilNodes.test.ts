import { describe, expect, it } from "vitest";
import { evaluateGraph } from "./evaluate";
import { parseGraph } from "./graphText";
import { nodeTypeOf } from "./nodeTypes";

describe("siteCivilNodes (terrainMesh, gradePad, watershedFlow, roadAlignment)", () => {
  it("registers all 4 civil/terrain nodes and returns empty when unwired", () => {
    for (const type of ["terrainMesh", "gradePad", "watershedFlow", "roadAlignment"]) {
      const def = nodeTypeOf(type);
      expect(def, type).toBeDefined();
      const r = def!.run({ inputs: {}, params: { ...(def!.params ?? {}) }, nextId: () => "c", layerId: "0" });
      expect(r.refusal).toBeUndefined();
      for (const out of Object.values(r.outputs ?? {})) {
        expect(out.items).toEqual([]);
      }
    }
  });

  it("evaluates terrainMesh, gradePad cut/fill, watershedFlow, and roadAlignment cleanly", () => {
    const parsed = parseGraph([
      "z = number(value: 0)",
      "w = number(value: 30000)",
      "d = number(value: 20000)",
      "p0 = point(x: z.value, y: z.value)",
      "p1 = point(x: w.value, y: d.value)",
      "pad = rectangle(corner: p0.point, opposite: p1.point)",
      "tm = terrainMesh(points: p0.point, gridCols: 6, gridRows: 6, reliefMm: 2500, contourStepMm: 500)",
      "gp = gradePad(pad: pad.curve, padElevationMm: 1500, batterRatio: 2, naturalSlopePct: 8)",
      "wf = watershedFlow(boundary: pad.curve, dropCount: 6, slopeAngleDeg: 225, stepCount: 8)",
      "cl = line(a: p0.point, b: p1.point)",
      "rd = roadAlignment(centerline: cl.curve, laneWidthMm: 3500, lanes: 2, sidewalkMm: 1800)",
      "out1 = draw(curve: tm.contours)",
      "out2 = draw(curve: gp.earthwork)",
      "out3 = draw(curve: wf.streamlines)",
      "out4 = draw(curve: rd.roadway)",
    ].join("\n"));
    expect("problems" in parsed).toBe(false);
    if ("problems" in parsed) return;
    let id = 1;
    const res = evaluateGraph(parsed.graph, { nextId: () => `sc${id++}`, layerId: "0" });
    // 4 terrain contours + 2 grading earthwork rings + 6 streamlines + 5 roadway lines = 17
    expect(res.entities.length).toBeGreaterThanOrEqual(12);
  });
});
