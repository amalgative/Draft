import { describe, expect, it } from "vitest";
import { scatterEntourageInRegion } from "./scatter3d";

describe("Poisson-Disk & Path-Station 3D Entourage Scatter Engine", () => {
  it("places non-overlapping Poisson-disk tree instances inside a closed polygon", () => {
    const region = [
      { x: 0, y: 0 },
      { x: 20000, y: 0 },
      { x: 20000, y: 15000 },
      { x: 0, y: 15000 },
    ];
    let seq = 1;
    const res = scatterEntourageInRegion(region, true, () => "sc-" + String(seq++), {
      asset: "deciduous_tree",
      minSpacingMm: 4500,
      maxCount: 25,
      seed: 42,
    });

    expect(res.blockName).toBe("ENT_DECIDUOUS_TREE");
    expect(res.instances.length).toBeGreaterThan(4);
    for (let i = 0; i < res.placements.length; i++) {
      for (let j = i + 1; j < res.placements.length; j++) {
        const a = res.placements[i]!;
        const b = res.placements[j]!;
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(4499);
      }
    }
  });

  it("places evenly spaced bollards along an open path", () => {
    let seq = 1;
    const res = scatterEntourageInRegion(
      [
        { x: 0, y: 0 },
        { x: 10000, y: 0 },
      ],
      false,
      () => "sc-" + String(seq++),
      { asset: "bollard_light", minSpacingMm: 2500, maxCount: 10, seed: 7 },
    );
    expect(res.instances.length).toBe(5);
  });

  it("includes true 3D SolidEntity primitives for all 6 entourage asset kinds", () => {
    const kinds = [
      "deciduous_tree",
      "conifer_tree",
      "shrub",
      "bollard_light",
      "bench",
      "person_figure",
    ] as const;
    let seq = 1;
    for (const asset of kinds) {
      const res = scatterEntourageInRegion(
        [
          { x: 0, y: 0 },
          { x: 8000, y: 0 },
          { x: 8000, y: 8000 },
          { x: 0, y: 8000 },
        ],
        true,
        () => "s3-" + String(seq++),
        { asset, minSpacingMm: 4000, maxCount: 4, seed: 11 },
      );
      const solids = res.blockDefinition.entities.filter((e) => e.type === "solid");
      expect(solids.length, asset).toBeGreaterThanOrEqual(2);
    }
  });
});
