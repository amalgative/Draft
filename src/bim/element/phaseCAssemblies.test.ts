import { describe, expect, it } from "vitest";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { regenerate } from "./solve";
import { BIM_MATERIAL_IDS } from "./materials";
import {
  ARCHITECTURAL_ASSEMBLY_PRESETS,
  insertAssemblyPreset,
} from "./assemblyPresets";
import { makeView } from "../views/view";
import {
  projectBimSectionOrElevation,
  refreshSectionAndElevationViews,
  sectionProjectionSignature,
} from "../views/sectionView";
import type { SolidEntity } from "../../engine/scene/entity";

function baseModel(): ElementModel {
  const m = new ElementModel(new IdMinter("test"));
  m.addLevel({ id: "lvl1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
  m.addLevel({ id: "lvl2", name: "Level 2", elevation: 3000, story: true, generatesPlan: true });
  m.addGrid({
    id: "gA",
    name: "A",
    sequence: "letter",
    start: { x: 0, y: -1000 },
    end: { x: 0, y: 6000 },
    bubbleStart: true,
    bubbleEnd: true,
    bottomLevelId: null,
    topLevelId: null,
  });
  m.addGrid({
    id: "g1",
    name: "1",
    sequence: "number",
    start: { x: -1000, y: 0 },
    end: { x: 6000, y: 0 },
    bubbleStart: true,
    bubbleEnd: true,
    bottomLevelId: null,
    topLevelId: null,
  });
  return m;
}

describe("Phase C BIM assemblies, stair/railing 3D polish & live sections", () => {
  it("inserts all architectural and structural assembly presets cleanly", () => {
    const m = baseModel();
    expect(ARCHITECTURAL_ASSEMBLY_PRESETS.length).toBe(7);

    const wallRes = insertAssemblyPreset(m, "ext-insulated-masonry");
    expect(wallRes.refusal).toBeNull();
    expect(wallRes.element?.category).toBe("wall");

    const fireRes = insertAssemblyPreset(m, "fire-2hr-partition");
    expect(fireRes.refusal).toBeNull();
    const timberRes = insertAssemblyPreset(m, "int-timber-partition");
    expect(timberRes.refusal).toBeNull();

    const doorRes = insertAssemblyPreset(m, "entry-storefront-door");
    expect(doorRes.refusal).toBeNull();
    expect(doorRes.element?.category).toBe("door");

    const winRes = insertAssemblyPreset(m, "casement-window");
    expect(winRes.refusal).toBeNull();
    expect(winRes.element?.category).toBe("window");

    const colRes = insertAssemblyPreset(m, "steel-w10-column");
    expect(colRes.refusal).toBeNull();
    expect(colRes.element?.category).toBe("column");

    const fndRes = insertAssemblyPreset(m, "concrete-pad-footing");
    expect(fndRes.refusal).toBeNull();
    expect(fndRes.element?.category).toBe("foundation");

    const regen = regenerate(m);
    expect(regen.entities.some((e) => e.type === "solid")).toBe(true);
  });

  it("emits stair treads, risers, stringers and railing steel solids with BIM materials", () => {
    const m = baseModel();
    m.addType({
      id: "t-stair",
      category: "stair",
      name: "Stair",
      parameters: [],
      values: { width: 1200, maxRiserHeight: 200, treadDepth: 280 },
    });
    m.addElement({
      id: "s1",
      category: "stair",
      typeId: "t-stair",
      host: { kind: "level", id: "lvl1" },
      level: "lvl1",
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4200, y: 0 } },
      parameters: { topLevel: "lvl2" },
    });
    m.addType({
      id: "t-rail",
      category: "railing",
      name: "Guardrail",
      parameters: [],
      values: { railHeight: 1000, balusterSpacing: 120 },
    });
    m.addElement({
      id: "r1",
      category: "railing",
      typeId: "t-rail",
      host: { kind: "level", id: "lvl1" },
      level: "lvl1",
      location: { kind: "polyline", points: [{ x: 0, y: 1200 }, { x: 2400, y: 1200 }] },
      parameters: {},
    });

    const regen = regenerate(m);
    const solids = regen.entities.filter((e): e is SolidEntity => e.type === "solid");
    expect(solids.some((s) => s.id.includes("tread3d-") && s.material === BIM_MATERIAL_IDS.wood)).toBe(true);
    expect(solids.some((s) => s.id.includes("riser3d-") && s.material === BIM_MATERIAL_IDS.concrete)).toBe(true);
    expect(solids.some((s) => s.id.includes(":strL") && s.material === BIM_MATERIAL_IDS.steel)).toBe(true);
    expect(solids.some((s) => s.id.includes(":strR") && s.material === BIM_MATERIAL_IDS.steel)).toBe(true);
    expect(solids.some((s) => s.id.startsWith("r1:") && s.material === BIM_MATERIAL_IDS.steel)).toBe(true);
  });

  it("produces level datum triangles and changing signatures on live section/elevation refresh", () => {
    const m = baseModel();
    insertAssemblyPreset(m, "ext-insulated-masonry");
    const sec = makeView("v-sec", "Section 1", "section");
    m.addView(sec);

    const sig1 = sectionProjectionSignature(m, sec);
    const proj = projectBimSectionOrElevation(m, sec);
    expect(proj.some((e) => e.id.includes(":lvltri:"))).toBe(true);

    insertAssemblyPreset(m, "fire-2hr-partition");
    const sig2 = sectionProjectionSignature(m, sec);
    expect(sig2).not.toBe(sig1);

    const refreshed = refreshSectionAndElevationViews(m);
    expect(refreshed).toHaveLength(1);
    expect(refreshed[0]?.viewId).toBe("v-sec");
    expect(refreshed[0]?.signature).toBe(sig2);
  });
});
