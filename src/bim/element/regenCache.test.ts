import { describe, expect, it } from "vitest";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { BIM_MATERIAL_IDS } from "./materials";
import { regenerate } from "./solve";
import { BimRegenCache } from "./regenCache";

function buildThreeLevelModel(): ElementModel {
  const m = new ElementModel(new IdMinter("rc"));
  m.addLevel({ id: "lvl1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  m.addLevel({ id: "lvl2", name: "Level 2", elevation: 3000, story: true, generatesPlan: true });
  m.addLevel({ id: "lvl3", name: "Level 3", elevation: 6000, story: true, generatesPlan: true });
  m.addType({
    id: "wt1",
    category: "wall",
    name: "Wall 200",
    parameters: [],
    values: {
      layers: JSON.stringify([
        { material: BIM_MATERIAL_IDS.concrete, thickness: 200, function: "structure" },
      ]),
    },
  });
  for (const [lid, wid] of [
    ["lvl1", "w1"],
    ["lvl2", "w2"],
    ["lvl3", "w3"],
  ] as const) {
    m.addElement({
      id: wid,
      category: "wall",
      typeId: "wt1",
      host: { kind: "level", id: lid },
      level: lid,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } },
      parameters: { height: 2800 },
    });
  }
  return m;
}

describe("BimRegenCache incremental dirty-level regeneration", () => {
  it("reuses unchanged levels after a single-level edit and matches full regenerate output", () => {
    const m = buildThreeLevelModel();
    const cache = new BimRegenCache();

    // Cold solve -> full fallback
    const first = cache.regenerateWithCache(m);
    expect(first.stats.fullFallback).toBe(true);
    expect(first.stats.totalLevels).toBe(3);

    // No change -> all 3 levels reused
    const unchanged = cache.regenerateWithCache(m);
    expect(unchanged.stats.fullFallback).toBe(false);
    expect(unchanged.stats.reusedLevels).toBe(3);
    expect(unchanged.stats.recomputedLevels).toBe(0);

    // Edit wall on Level 1 -> only Level 1 recomputed; Levels 2 & 3 reused
    const w1 = m.element("w1")!;
    w1.location = { kind: "line", start: { x: 0, y: 0 }, end: { x: 6500, y: 0 } };
    const inc = cache.regenerateWithCache(m);
    expect(inc.stats.fullFallback).toBe(false);
    expect(inc.stats.recomputedLevels).toBe(1);
    expect(inc.stats.reusedLevels).toBe(2);

    const full = regenerate(m);
    const incIds = inc.entities.map((e) => e.id).sort();
    const fullIds = full.entities.map((e) => e.id).sort();
    expect(incIds).toEqual(fullIds);
  });
});
