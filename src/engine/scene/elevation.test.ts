import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { makeLine, makeCircle } from "./entity";
import { pt } from "../geometry/vec";
import { serialize, deserialize } from "../../io/amdr";
import { exportDxf as exportAny } from "../export/dxf";

/**
 * ⚠⚠ **Pinned to R12, because that is what this file is ABOUT.** `exportDxf`'s
 * default moved to R2000 on 2026-08-30 (spec.md §13.2), and every assertion
 * below describes an R12 output — the POLYLINE a spline becomes, the exploded
 * hatch, the lineweight loss. Letting them follow the default would not have
 * tested the new version; it would have deleted the old one's coverage and
 * called the deletion a pass.
 */
const exportDxf = (drawing: Parameters<typeof exportAny>[0]) => exportAny(drawing, "R12");


/**
 * Phase 4.0's whole surface: an entity's distance from the WCS XY plane
 * (spec.md §16.1). No rendering changes — the 2D pane is a top view, so
 * elevated geometry draws exactly where it always did.
 */
describe("elevation on entities", () => {
  it("is absent by default, so a flat drawing carries no field at all", () => {
    const d = new Drawing("d", "D");
    const line = makeLine("1", pt(0, 0), pt(10, 0), d.activeLayer);
    expect(line.elevation).toBeUndefined();
    expect("elevation" in line).toBe(false);
  });

  it("does not change an entity's bounds — a top view is unaffected by Z", () => {
    // The reason elevation can land before any 3D rendering exists.
    const flat = makeCircle("1", pt(0, 0), 5, "0");
    const high = { ...makeCircle("2", pt(0, 0), 5, "0"), elevation: 100 };
    const d = new Drawing("d", "D");
    d.add(flat);
    d.add(high);
    expect([...d.all()].map((e) => e.id)).toHaveLength(2);
    // Both circles occupy the same plan extent.
    const b = d.extents()!;
    expect(b.minX).toBeCloseTo(-5);
    expect(b.maxX).toBeCloseTo(5);
  });
});

describe("current elevation", () => {
  it("starts at zero", () => {
    expect(new Drawing("d", "D").currentElevation).toBe(0);
  });

  it("rejects a non-finite value rather than poisoning every later entity", () => {
    const d = new Drawing("d", "D");
    d.currentElevation = Number.NaN;
    expect(d.currentElevation).toBe(0);
  });

  it("accepts a negative elevation — a basement slab is below the datum", () => {
    const d = new Drawing("d", "D");
    d.currentElevation = -3.5;
    expect(d.currentElevation).toBe(-3.5);
  });
});

describe("hasElevatedGeometry", () => {
  const withLine = (elevation?: number) => {
    const d = new Drawing("d", "D");
    const l = makeLine(d.nextId(), pt(0, 0), pt(1, 0), d.activeLayer);
    d.add(elevation === undefined ? l : { ...l, elevation });
    return d;
  };

  it("is false for a flat drawing", () => {
    expect(withLine().hasElevatedGeometry()).toBe(false);
  });

  it("is false when an elevation is explicitly zero", () => {
    // Absent and 0 mean the same plane; neither should light up the Z readout.
    expect(withLine(0).hasElevatedGeometry()).toBe(false);
  });

  it("is true once anything sits off the XY plane", () => {
    expect(withLine(12).hasElevatedGeometry()).toBe(true);
  });

  it("notices geometry below the plane too", () => {
    expect(withLine(-4).hasElevatedGeometry()).toBe(true);
  });
});

describe("round-tripping", () => {
  it("survives save and load", () => {
    const d = new Drawing("d", "D");
    const l = makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer);
    d.add({ ...l, elevation: 7.5 });

    const { drawing } = deserialize(serialize(d), "d2");
    expect([...drawing.all()][0].elevation).toBe(7.5);
  });

  it("leaves a flat drawing's file free of elevation entirely", () => {
    const d = new Drawing("d", "D");
    d.add(makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer));
    expect(JSON.stringify(serialize(d))).not.toContain("elevation");
  });
});

describe("DXF export", () => {
  const dxfFor = (elevation?: number) => {
    const d = new Drawing("d", "D");
    const l = makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer);
    d.add(elevation === undefined ? l : { ...l, elevation });
    return exportDxf(d).text;
  };

  it("writes a flat line with Z groups of zero", () => {
    // Group 30 is the first point's Z; R12 has always had it.
    const text = dxfFor();
    expect(text).toContain("\r\n30\r\n0\r\n");
  });

  it("carries the elevation into the Z groups", () => {
    const text = dxfFor(7.5);
    expect(text).toContain("\r\n30\r\n7.5\r\n");
    // Both endpoints of a planar line sit at the same Z (group 31 is the
    // second point: point(11,…) writes 11=x, 21=y, 31=z).
    expect(text).toContain("\r\n31\r\n7.5\r\n");
  });
});
