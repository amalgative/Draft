import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeCircle, makePoint } from "../scene/entity";
import { pt } from "../geometry/vec";
import { extractDrillHoles, writeDrillGcode } from "./drillToolpath";

describe("drillToolpath", () => {
  it("extracts circle centers & points, deduplicates coincident holes, and orders nearest-neighbor", () => {
    const d = new Drawing("dr", "Holes");
    const l0 = d.activeLayer;
    d.add(makeCircle("far", pt(100, 100), 4, l0));
    d.add(makeCircle("near", pt(10, 10), 3, l0));
    d.add(makePoint("dupNear", pt(10, 10), l0));
    d.add(makePoint("mid", pt(25, 12), l0));

    const holes = extractDrillHoles([...d.all()]);
    expect(holes).toHaveLength(3);
    expect(holes[0]!.x).toBe(10);
    expect(holes[1]!.x).toBe(25);
    expect(holes[2]!.x).toBe(100);
  });

  it("emits G83 canned peck cycles on LinuxCNC/Mach3/FANUC and expanded G0/G1 pecks on GRBL", () => {
    const d = new Drawing("dr2", "Peck");
    d.add(makeCircle("c1", pt(10, 20), 2.5, d.activeLayer));
    d.add(makeCircle("c2", pt(40, 20), 2.5, d.activeLayer));
    const holes = extractDrillHoles([...d.all()]);

    const canned = writeDrillGcode(holes, {
      unit: "millimeters",
      post: "linuxcnc",
      cutDepth: 6,
      peckDepth: 2,
      feedRate: 250,
    });
    expect(canned.gcode).toContain("G83 X10 Y20 Z-6 R2 Q2 F250");
    expect(canned.gcode).toContain("X40 Y20");
    expect(canned.gcode).toContain("G80");
    expect(canned.passCount).toBe(3);

    const expanded = writeDrillGcode(holes, {
      unit: "millimeters",
      post: "grbl",
      cutDepth: 5,
      peckDepth: 2,
      feedRate: 200,
    });
    expect(expanded.gcode).not.toContain("G83");
    expect(expanded.gcode).toContain("G1 Z-2 F200");
    expect(expanded.gcode).toContain("G1 Z-4 F200");
    expect(expanded.gcode).toContain("G1 Z-5 F200");
  });
});
