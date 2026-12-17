import { describe, expect, it } from "vitest";
import { BY_LAYER } from "../scene/entity";
import { applyHoldingTabs, computeLeadIn } from "./profileTabs";
import type { CutPath } from "./profileExport";

function squarePart(size = 100): CutPath {
  return {
    closed: true,
    role: "part",
    layerId: "0",
    color: BY_LAYER,
    reversed: false,
    faceted: false,
    mixedLayers: false,
    at: { x: 0, y: 0 },
    vertices: [
      { x: 0, y: 0, bulge: 0 },
      { x: size, y: 0, bulge: 0 },
      { x: size, y: size, bulge: 0 },
      { x: 0, y: size, bulge: 0 },
    ],
  };
}

describe("profileTabs — holding tabs and lead-ins", () => {
  it("splits an outer CCW square into N open cut segments leaving N bridges of requested width", () => {
    const sq = squarePart(100); // perimeter = 400
    const res = applyHoldingTabs([sq], { count: 4, width: 4 });
    expect(res.tabCount).toBe(4);
    expect(res.tabs).toHaveLength(4);
    expect(res.paths).toHaveLength(4);
    expect(res.paths.every((p) => p.closed === false)).toBe(true);
    // Centers at 50, 150, 250, 350 -> midpoints of the 4 sides!
    expect(res.tabs[0]!.mid).toEqual({ x: 50, y: 0 });
    expect(res.tabs[1]!.mid).toEqual({ x: 100, y: 50 });
    expect(res.tabs[2]!.mid).toEqual({ x: 50, y: 100 });
    expect(res.tabs[3]!.mid).toEqual({ x: 0, y: 50 });
  });

  it("skips holes when outerOnly is true (default), and includes holes when outerOnly is false", () => {
    const hole: CutPath = { ...squarePart(40), role: "hole" };
    const skip = applyHoldingTabs([hole], { count: 2, width: 2 });
    expect(skip.tabCount).toBe(0);
    expect(skip.paths).toHaveLength(1);
    expect(skip.paths[0]!.closed).toBe(true);

    const include = applyHoldingTabs([hole], { count: 2, width: 2, outerOnly: false });
    expect(include.tabCount).toBe(2);
    expect(include.paths).toHaveLength(2);
  });

  it("computes perpendicular outside lead-in point for a CCW outer contour", () => {
    const sq = squarePart(100); // First edge is (0,0) -> (100,0), CCW, so outside is y < 0
    const lead = computeLeadIn(sq, { length: 5 });
    expect(lead).not.toBeNull();
    expect(lead!.start).toEqual({ x: 0, y: 0 });
    expect(lead!.entry.x).toBeCloseTo(0, 6);
    expect(lead!.entry.y).toBeCloseTo(-5, 6);
  });
});
