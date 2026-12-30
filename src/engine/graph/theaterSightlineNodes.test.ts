import { describe, expect, it } from "vitest";
import { evaluateGraph } from "./evaluate";
import { parseGraph } from "./graphText";
import { nodeTypeOf } from "./nodeTypes";

describe("Theater Sightline, Isovist & Acoustic Ray-Trace Nodes (86 -> 90)", () => {
  it("evaluates tierSeatingBowl, sightlineCheck, isovist2d, and acousticRayTrace cleanly", () => {
    for (const name of ["tierSeatingBowl", "sightlineCheck", "isovist2d", "acousticRayTrace"]) {
      expect(nodeTypeOf(name), name).toBeDefined();
    }

    const parsed = parseGraph([
      "rows = number(value: 8) @ 20,40",
      "riser = number(value: 220) @ 20,140",
      "origin = point(x: 0, y: 0) @ 20,240",
      "bowl = tierSeatingBowl(rowCount: rows.value, riserStepMm: riser.value) @ 240,60",
      "sight = sightlineCheck(seats: bowl.seats, riserStepMm: riser.value) @ 500,60",
      "ac = acousticRayTrace(seats: bowl.seats, ceilingHeightMm: 9500, reflectorTiltDeg: 8) @ 500,240",
      "iso = isovist2d(origin: origin.point, obstacles: bowl.rows) @ 500,400",
      "out1 = draw(curve: bowl.rows, solid: bowl.solids) @ 760,60",
      "out2 = draw(curve: sight.rays, solid: sight.tubes) @ 760,180",
      "out3 = draw(curve: ac.rayPaths, solid: ac.tubes) @ 760,300",
      "out4 = draw(curve: iso.viewshed) @ 760,420",
    ].join("\n"));

    expect("problems" in parsed).toBe(false);
    if ("problems" in parsed) return;

    let seq = 1;
    const res = evaluateGraph(parsed.graph, { layerId: "0", nextId: () => "th-" + String(seq++) });
    expect(res.entities.length).toBeGreaterThan(25);
    const solids = res.entities.filter((e) => e.type === "solid");
    expect(solids.length).toBeGreaterThan(20);
  });

  it("emits 3D solids for pvArrayLayout, terrainMesh, and gradePad", () => {
    const parsed = parseGraph([
      "z = number(value: 0) @ 20,20",
      "w = number(value: 16000) @ 20,80",
      "d = number(value: 12000) @ 20,140",
      "p0 = point(x: z.value, y: z.value) @ 140,40",
      "p1 = point(x: w.value, y: d.value) @ 140,120",
      "rect = rectangle(corner: p0.point, opposite: p1.point) @ 280,80",
      "pv = pvArrayLayout(boundary: rect.curve, tiltDeg: 25) @ 480,40",
      "tm = terrainMesh(points: p0.point, gridCols: 6, gridRows: 6, reliefMm: 2400) @ 480,180",
      "gp = gradePad(pad: rect.curve, padElevationMm: 1400) @ 480,320",
      "o1 = draw(solid: pv.solids) @ 740,40",
      "o2 = draw(solid: tm.terrainSolid) @ 740,180",
      "o3 = draw(solid: gp.padSolid) @ 740,320",
    ].join("\n"));

    expect("problems" in parsed).toBe(false);
    if ("problems" in parsed) return;

    let seq = 1;
    const res = evaluateGraph(parsed.graph, { layerId: "0", nextId: () => "g3-" + String(seq++) });
    const solids = res.entities.filter((e) => e.type === "solid");
    expect(solids.length).toBeGreaterThan(10);
  });
});
