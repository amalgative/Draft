import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import {
  buildEntourageBlock,
  buildTerrainElevationSampler,
  collectScatterExclusionRegions,
  entourageClearanceMm,
  scatterBiomeInRegion,
  scatterEntourageInRegion,
} from "./scatter3d";
import { makeMeshSolid } from "../graph/meshSolidHelper";

function makeBoxSolid(
  id: string,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  height = 3000,
  layerId = "0",
): SolidEntity {
  const length = maxX - minX;
  const width = maxY - minY;
  return {
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    elevation: 0,
    at: { x: minX + length * 0.5, y: minY + width * 0.5 },
    rotation: 0,
    primitive: { kind: "box", length, width, height },
  };
}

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

  it("keeps deciduous trees outside explicit excludeRegions with default canopy clearance", () => {
    const region = [
      { x: -12000, y: -12000 },
      { x: 26000, y: -12000 },
      { x: 26000, y: 22000 },
      { x: -12000, y: 22000 },
    ];
    const bldg = { minX: 0, minY: 0, maxX: 14000, maxY: 10000 };
    const margin = entourageClearanceMm("deciduous_tree");
    expect(margin).toBe(2200);
    let seq = 1;
    const res = scatterEntourageInRegion(region, true, () => "ex-" + String(seq++), {
      asset: "deciduous_tree",
      minSpacingMm: 4500,
      maxCount: 60,
      seed: 9043,
      excludeRegions: [bldg],
    });
    expect(res.placements.length).toBeGreaterThan(5);
    for (const p of res.placements) {
      const insideExpanded =
        p.x >= bldg.minX - margin &&
        p.x <= bldg.maxX + margin &&
        p.y >= bldg.minY - margin &&
        p.y <= bldg.maxY + margin;
      expect(insideExpanded, `tree at (${p.x}, ${p.y})`).toBe(false);
    }
  });

  it("merges hollow 4-wall + corridor-wall building solids into one footprint so zero trees spawn inside rooms", () => {
    const region = [
      { x: -14000, y: -14000 },
      { x: 28000, y: -14000 },
      { x: 28000, y: 24000 },
      { x: -14000, y: 24000 },
    ];
    const walls = [
      // Outer perimeter walls (14m x 10m) with no floor slab
      makeBoxSolid("wS", 0, -110, 14000, 110),
      makeBoxSolid("wN", 0, 9890, 14000, 10110),
      makeBoxSolid("wW", -110, 0, 110, 10000),
      makeBoxSolid("wE", 13890, 0, 14110, 10000),
      // Interior corridor walls
      makeBoxSolid("wCS", 0, 4190, 14000, 4310),
      makeBoxSolid("wCN", 0, 5690, 14000, 5810),
    ];
    const merged = collectScatterExclusionRegions(walls, region, {
      ignoreLayerIds: new Set(["ENTOURAGE_3D"]),
    });
    expect(merged).toHaveLength(1);
    expect(merged[0]!.minX).toBeCloseTo(-110);
    expect(merged[0]!.maxX).toBeCloseTo(14110);
    expect(merged[0]!.minY).toBeCloseTo(-110);
    expect(merged[0]!.maxY).toBeCloseTo(10110);

    let seq = 1;
    const res = scatterEntourageInRegion(region, true, () => "hw-" + String(seq++), {
      asset: "deciduous_tree",
      minSpacingMm: 5000,
      maxCount: 60,
      seed: 9043,
      excludeRegions: merged,
    });
    expect(res.placements.length).toBeGreaterThan(5);
    for (const p of res.placements) {
      const insideBuilding = p.x >= 0 && p.x <= 14000 && p.y >= 0 && p.y <= 10000;
      expect(insideBuilding, `tree at (${p.x}, ${p.y})`).toBe(false);
    }
  });

  it("keeps two separate buildings 10m apart distinct so trees still scatter in the courtyard between them", () => {
    const region = [
      { x: -10000, y: -10000 },
      { x: 40000, y: -10000 },
      { x: 40000, y: 20000 },
      { x: -10000, y: 20000 },
    ];
    const b1 = makeBoxSolid("b1", 0, 0, 8000, 8000);
    const b2 = makeBoxSolid("b2", 18000, 0, 26000, 8000);
    const excluded = collectScatterExclusionRegions([b1, b2], region);
    expect(excluded).toHaveLength(2);

    let seq = 1;
    const res = scatterEntourageInRegion(region, true, () => "ct-" + String(seq++), {
      asset: "shrub",
      minSpacingMm: 3000,
      maxCount: 80,
      seed: 123,
      excludeRegions: excluded,
    });
    const inCourtyard = res.placements.some(
      (p) => p.x > 8700 && p.x < 17300 && p.y > 0 && p.y < 8000,
    );
    expect(inCourtyard).toBe(true);
  });

  it("ignores site-wide terrain solids covering >= 85% of the scatter region while excluding buildings on top", () => {
    const region = [
      { x: -10000, y: -10000 },
      { x: 24000, y: -10000 },
      { x: 24000, y: 20000 },
      { x: -10000, y: 20000 },
    ];
    const terrain = makeBoxSolid("ground", -12000, -12000, 26000, 22000, 100);
    const building = makeBoxSolid("bldg", 2000, 2000, 10000, 8000, 3500);
    const excluded = collectScatterExclusionRegions([terrain, building], region);
    expect(excluded).toHaveLength(1);
    expect(excluded[0]).toEqual({ minX: 2000, minY: 2000, maxX: 10000, maxY: 8000 });

    let seq = 1;
    const res = scatterEntourageInRegion(region, true, () => "tr-" + String(seq++), {
      asset: "deciduous_tree",
      minSpacingMm: 4500,
      maxCount: 40,
      seed: 99,
      excludeRegions: excluded,
    });
    expect(res.placements.length).toBeGreaterThan(3);
  });

  it("skips open-path bollards that fall inside an excluded building footprint", () => {
    let seq = 1;
    const res = scatterEntourageInRegion(
      [
        { x: 0, y: 0 },
        { x: 20000, y: 0 },
      ],
      false,
      () => "op-" + String(seq++),
      {
        asset: "bollard_light",
        minSpacingMm: 2500,
        maxCount: 20,
        seed: 7,
        excludeRegions: [{ minX: 6000, minY: -1000, maxX: 12000, maxY: 1000 }],
        excludeMarginMm: 500,
      },
    );
    expect(res.placements.length).toBeGreaterThan(0);
    for (const p of res.placements) {
      expect(p.x < 5500 || p.x > 12500, `bollard at x=${p.x}`).toBe(true);
    }
  });

  it("supports all 11 asset kinds, seasonal tree blocks, and terrain-draped Z sampling", () => {
    const allKinds = [
      "deciduous_tree",
      "conifer_tree",
      "shrub",
      "bollard_light",
      "bench",
      "person_figure",
      "car_sedan",
      "street_lamp",
      "planter_box",
      "hedge_row",
      "outdoor_table",
    ] as const;
    let seq = 1;
    for (const asset of allKinds) {
      const { definition } = buildEntourageBlock(asset, () => "k-" + String(seq++));
      const solids = definition.entities.filter((e) => e.type === "solid");
      expect(solids.length, asset).toBeGreaterThanOrEqual(2);
      expect(entourageClearanceMm(asset)).toBeGreaterThan(0);
    }
    const autumn = buildEntourageBlock("deciduous_tree", () => "a-" + String(seq++), "ENTOURAGE_3D", "autumn");
    expect(autumn.blockName).toBe("ENT_DECIDUOUS_TREE_AUTUMN");
    const winter = buildEntourageBlock("deciduous_tree", () => "w-" + String(seq++), "ENTOURAGE_3D", "winter");
    expect(winter.blockName).toBe("ENT_DECIDUOUS_TREE_WINTER");

    // Sloped terrain mesh (0..20000mm rising linearly Z = 0..4000mm along Y)
    const terrain = makeMeshSolid(
      "topo-1",
      "SITE_TOPO",
      "#4d7c0f",
      [0, 0, 0, 20000, 0, 0, 20000, 20000, 4000, 0, 20000, 4000],
      [0, 1, 2, 0, 2, 3],
      [{ x: 0, y: 0 }, { x: 20000, y: 0 }, { x: 20000, y: 20000 }, { x: 0, y: 20000 }],
      "site_topo_terrain",
    );
    const sampler = buildTerrainElevationSampler([terrain]);
    expect(sampler).toBeDefined();
    expect(sampler!(10000, 10000)).toBeCloseTo(2000, 0);

    const draped = scatterEntourageInRegion(
      [{ x: 1000, y: 5000 }, { x: 19000, y: 5000 }, { x: 19000, y: 19000 }, { x: 1000, y: 19000 }],
      true,
      () => "dr-" + String(seq++),
      { asset: "deciduous_tree", minSpacingMm: 5000, maxCount: 10, seed: 55, sampleElevationMm: sampler },
    );
    expect(draped.placements.length).toBeGreaterThan(2);
    for (const p of draped.placements) {
      expect(p.z).toBeGreaterThan(900);
    }

    // Multi-species Biome scatter (parkland & streetscape)
    const park = scatterBiomeInRegion(
      [{ x: 0, y: 0 }, { x: 30000, y: 0 }, { x: 30000, y: 30000 }, { x: 0, y: 30000 }],
      () => "bm-" + String(seq++),
      { biome: "parkland", minSpacingMm: 4500, maxCount: 40, seed: 77 },
    );
    expect(park.blocks.length).toBeGreaterThanOrEqual(2);
    expect(park.instances.length).toBeGreaterThan(10);
  });
});
