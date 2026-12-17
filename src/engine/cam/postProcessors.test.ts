import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeCircle } from "../scene/entity";
import { pt } from "../geometry/vec";
import { planProfileExport } from "./profileExport";
import { writeProfileGcode } from "./gcodeExport";
import { GCODE_POST_IDS, getPostProcessor } from "./postProcessors";

describe("G-code post-processor presets", () => {
  it("exposes all 5 presets and emits dialect-specific headers, spindle codes, and footers", () => {
    expect(GCODE_POST_IDS).toEqual(["grbl", "linuxcnc", "mach3", "fanuc", "laser"]);
    expect(getPostProcessor("unknown").id).toBe("grbl");

    const d = new Drawing("pp", "PostPart");
    d.add(makeCircle(d.nextId(), pt(20, 20), 10, d.activeLayer));
    const plan = planProfileExport([...d.all()], {
      block: (id) => d.block(id),
      arrayItems: (e) => d.arrayItems(e),
    });

    const linux = writeProfileGcode(plan, {
      unit: "millimeters",
      post: "linuxcnc",
      cutDepth: 2,
      stepDown: 2,
      feedRate: 500,
    });
    expect(linux.gcode).toContain("G64 P0.05");
    expect(linux.gcode).toContain("M2");

    const fanuc = writeProfileGcode(plan, {
      unit: "millimeters",
      post: "fanuc",
      cutDepth: 2,
      stepDown: 2,
      feedRate: 500,
    });
    expect(fanuc.gcode.startsWith("%\n")).toBe(true);
    expect(fanuc.gcode.trim().endsWith("%")).toBe(true);
    expect(fanuc.gcode).toContain("G80");
    expect(fanuc.gcode).toContain("M30");

    const laser = writeProfileGcode(plan, {
      unit: "millimeters",
      post: "laser",
      cutDepth: 1,
      stepDown: 1,
      feedRate: 900,
      spindleRpm: 1000,
    });
    expect(laser.gcode).toContain("M4 S1000");
  });
});
