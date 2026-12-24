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

  it("handles a 5-storey 400+ element model with rooms and single-storey columns incrementally", () => {
    const m = new ElementModel(new IdMinter("b5"));
    const levelIds: string[] = [];
    for (let i = 0; i < 5; i++) {
      const lid = `L${i + 1}`;
      levelIds.push(lid);
      m.addLevel({ id: lid, name: `Level ${i + 1}`, elevation: i * 3200, story: true, generatesPlan: true });
    }
    m.addType({
      id: "wt",
      category: "wall",
      name: "W200",
      parameters: [],
      values: { layers: JSON.stringify([{ material: BIM_MATERIAL_IDS.concrete, thickness: 200, function: "structure" }]) },
    });
    m.addType({
      id: "ct",
      category: "column",
      name: "C300",
      parameters: [],
      values: { sectionWidth: 300, sectionDepth: 300, material: "concrete" },
    });
    m.addType({ id: "rt", category: "room", name: "Room", parameters: [], values: {} });

    // 5 storeys x (40 walls + 40 single-storey columns + 1 room) = 405 elements
    for (let li = 0; li < 5; li++) {
      const lid = levelIds[li]!;
      for (let wi = 0; wi < 40; wi++) {
        m.addElement({
          id: `w-${li}-${wi}`,
          category: "wall",
          typeId: "wt",
          host: { kind: "level", id: lid },
          level: lid,
          location: {
            kind: "line",
            start: { x: wi * 2000, y: 0 },
            end: { x: wi * 2000 + 1800, y: 0 },
          },
          parameters: { height: 3000 },
        });
      }
      for (let ci = 0; ci < 40; ci++) {
        m.addElement({
          id: `c-${li}-${ci}`,
          category: "column",
          typeId: "ct",
          host: { kind: "level", id: lid },
          level: lid,
          location: { kind: "line", start: { x: ci * 2000, y: 4000 }, end: { x: ci * 2000, y: 4000 } },
          parameters: { x: ci * 2000, y: 4000 },
        });
      }
      m.addElement({
        id: `r-${li}`,
        category: "room",
        typeId: "rt",
        host: { kind: "level", id: lid },
        level: lid,
        location: { kind: "line", start: { x: 1000, y: 2000 }, end: { x: 1000, y: 2000 } },
        parameters: { name: `Room ${li + 1}`, number: `${li + 1}01` },
      });
    }
    expect(m.elements().length).toBeGreaterThanOrEqual(400);

    const cache = new BimRegenCache();
    const cold = cache.regenerateWithCache(m);
    expect(cold.stats.fullFallback).toBe(true);

    // Modify one wall on Level 3 only
    const edited = m.element("w-2-0")!;
    edited.location = { kind: "line", start: { x: 0, y: 0 }, end: { x: 1950, y: 0 } };
    const inc = cache.regenerateWithCache(m);
    expect(inc.stats.fullFallback).toBe(false);
    expect(inc.stats.recomputedLevels).toBe(1);
    expect(inc.stats.reusedLevels).toBe(4);

    const full = regenerate(m);
    expect(inc.entities.map((e) => e.id).sort()).toEqual(full.entities.map((e) => e.id).sort());
  });
});
