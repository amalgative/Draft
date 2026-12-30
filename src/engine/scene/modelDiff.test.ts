import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, type LineEntity } from "./entity";
import { buildDiffRevClouds, computeDrawingDiff, formatDiffCsv } from "./modelDiff";

function line(id: string, x1: number, y1: number, x2: number, y2: number): LineEntity {
  return {
    id,
    type: "line",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    a: { x: x1, y: y1 },
    b: { x: x2, y: y2 },
  };
}

describe("modelDiff (2D/3D Visual Diff & Revision Clouds)", () => {
  it("classifies added, modified, deleted, and unchanged entities and emits CSV + rev clouds", () => {
    const baseline = [
      line("e1", 0, 0, 1000, 0),
      line("e2", 0, 1000, 1000, 1000),
      line("e3", 5000, 0, 6000, 0),
    ];
    const current = [
      line("e1", 0, 0, 1000, 0), // unchanged
      line("e2", 0, 1000, 1500, 1000), // modified
      line("e4", 5000, 2000, 6000, 2000), // added
      // e3 deleted
    ];

    const diff = computeDrawingDiff(baseline, current);
    expect(diff.unchangedCount).toBe(1);
    expect(diff.modifiedCount).toBe(1);
    expect(diff.addedCount).toBe(1);
    expect(diff.deletedCount).toBe(1);
    expect(diff.entries).toHaveLength(3);

    const csv = formatDiffCsv(diff);
    expect(csv).toContain("e2,modified,line,0");
    expect(csv).toContain("e4,added,line,0");
    expect(csv).toContain("e3,deleted,line,0");

    let n = 1;
    const clouds = buildDiffRevClouds(diff, "DIFF_REVCLOUDS", () => `rc-${n++}`, 200);
    expect(clouds.length).toBeGreaterThanOrEqual(2);
    expect(clouds.every((c) => c.closed && c.color === "#ef4444")).toBe(true);
  });
});
