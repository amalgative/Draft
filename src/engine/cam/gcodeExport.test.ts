import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeCircle, makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";
import { planProfileExport } from "./profileExport";
import { writePocketGcode, writeProfileGcode } from "./gcodeExport";
import { generatePocketToolpath } from "./pocketToolpath";

describe("writeProfileGcode", () => {
  it("writes deterministic multi-pass CNC G-code with G21/G20, G2/G3 arcs, and holding tabs", () => {
    const d = new Drawing("g", "Part");
    const l0 = d.activeLayer;
    // 100x60 outer rectangle + inner 20-radius hole
    d.add(makeLine(d.nextId(), pt(0, 0), pt(100, 0), l0));
    d.add(makeLine(d.nextId(), pt(100, 0), pt(100, 60), l0));
    d.add(makeLine(d.nextId(), pt(100, 60), pt(0, 60), l0));
    d.add(makeLine(d.nextId(), pt(0, 60), pt(0, 0), l0));
    d.add(makeCircle(d.nextId(), pt(50, 30), 20, l0));

    const plan = planProfileExport([...d.all()], {
      block: (id) => d.block(id),
      arrayItems: (e) => d.arrayItems(e),
    });
    expect(plan.refusals).toEqual([]);

    const out = writeProfileGcode(plan, {
      unit: "millimeters",
      cutDepth: 6,
      stepDown: 2,
      feedRate: 800,
      plungeFeed: 250,
      tabCount: 4,
      tabWidth: 3,
      leadInLength: 4,
    });
    expect(out.passCount).toBe(3);
    expect(out.tabCount).toBe(4);
    expect(out.unitAssumed).toBe(false);
    expect(out.gcode).toContain("G21 G90 G17 G40 G49");
    expect(out.gcode).toContain("M3 S12000");
    expect(out.gcode).toContain("G1 Z-2 F250");
    expect(out.gcode).toContain("G1 Z-4 F250");
    expect(out.gcode).toContain("G1 Z-6 F250");
    expect(out.gcode).toMatch(/G2 |G3 /);
    expect(out.gcode.trim().endsWith("M2")).toBe(true);
  });

  it("emits G20 for inches and marks unitAssumed for unitless drawings", () => {
    const d = new Drawing("u", "Inch");
    const l0 = d.activeLayer;
    d.add(makeCircle(d.nextId(), pt(2, 2), 1, l0));
    const plan = planProfileExport([...d.all()], {
      block: (id) => d.block(id),
      arrayItems: (e) => d.arrayItems(e),
    });

    const inchRes = writeProfileGcode(plan, {
      unit: "inches",
      cutDepth: 0.5,
      stepDown: 0.25,
      feedRate: 30,
      spindleRpm: 0,
    });
    expect(inchRes.gcode).toContain("G20 G90 G17");
    expect(inchRes.gcode).not.toContain("M3 ");
    expect(inchRes.unitAssumed).toBe(false);

    const unitlessRes = writeProfileGcode(plan, {
      unit: "unitless",
      cutDepth: 2,
      stepDown: 2,
      feedRate: 500,
    });
    expect(unitlessRes.gcode).toContain("G21 ");
    expect(unitlessRes.unitAssumed).toBe(true);
  });

  it("writes deterministic multi-pass pocket clearing G-code with G2/G3 arcs and zero holding tabs", () => {
    const d = new Drawing("pk", "CircularPocket");
    const l0 = d.activeLayer;
    d.add(makeCircle("c1", pt(30, 30), 18, l0));

    const plan = planProfileExport([...d.all()], {
      block: (id) => d.block(id),
      arrayItems: (e) => d.arrayItems(e),
    });
    const pocket = generatePocketToolpath(plan, {
      toolDiameter: 4,
      stepover: 0.5,
      direction: "inside-out",
    });
    expect(pocket.ringCount).toBeGreaterThan(2);

    const out = writePocketGcode(pocket, {
      unit: "millimeters",
      cutDepth: 4,
      stepDown: 2,
      feedRate: 600,
    });
    expect(out.passCount).toBe(2);
    expect(out.tabCount).toBe(0);
    expect(out.gcode).toContain("Pocket Clearing");
    expect(out.gcode).toContain("G21 G90 G17");
    expect(out.gcode).toContain("G1 Z-2");
    expect(out.gcode).toContain("G1 Z-4");
    expect(out.gcode).toMatch(/G2 |G3 /);
  });
});
