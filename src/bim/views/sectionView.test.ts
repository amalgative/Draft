import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { ensureDefaultElementTypeFromModel } from "../commands/bimTypeUtil";
import { defaultLevels } from "../element/datum/level";
import { IdMinter } from "../element/ids";
import { ElementModel } from "../element/model";
import { syncEmitted } from "../element/sync";
import { projectBimSectionOrElevation } from "./sectionView";
import { BUILT_VIEW_TYPES, makeView, viewRefusal } from "./view";

function buildModel(): ElementModel {
  const model = new ElementModel(new IdMinter("sec"));
  for (const l of defaultLevels(() => model.mint())) model.addLevel(l);
  const lvl = model.levels()[0]!;
  const wallType = ensureDefaultElementTypeFromModel(model, "wall", "Wall 200", [], { thickness: 200 });
  model.addElement({
    id: model.mint(),
    category: "wall",
    typeId: wallType,
    host: { kind: "level", id: lvl.id },
    level: lvl.id,
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
    parameters: { height: 3000 },
  });
  model.addElement({
    id: model.mint(),
    category: "wall",
    typeId: wallType,
    host: { kind: "level", id: lvl.id },
    level: lvl.id,
    location: { kind: "line", start: { x: 4000, y: 0 }, end: { x: 4000, y: 3000 } },
    parameters: { height: 3000 },
  });
  return model;
}

describe("BIM section & elevation views", () => {
  it("admits section and elevation as built view types with null refusal", () => {
    expect(BUILT_VIEW_TYPES.has("section")).toBe(true);
    expect(BUILT_VIEW_TYPES.has("elevation")).toBe(true);
    const sec = makeView("v-sec", "Section A-A", "section");
    const elev = { ...makeView("v-el", "South Elevation", "elevation"), elevationDirection: "south" as const };
    expect(viewRefusal(sec)).toBeNull();
    expect(viewRefusal(elev)).toBeNull();
  });

  it("projects section cut polylines and level datum lines/labels", () => {
    const model = buildModel();
    const sec = {
      ...makeView("v-sec", "Section A-A", "section"),
      sectionCut: { start: { x: 2000, y: -1000 }, end: { x: 2000, y: 2000 } },
    };
    const entities = projectBimSectionOrElevation(model, sec);
    expect(entities.length).toBeGreaterThan(4);
    const cutPolylines = entities.filter((e) => e.type === "polyline");
    expect(cutPolylines.length).toBeGreaterThanOrEqual(1);
    const levelLines = entities.filter((e) => e.generatedBy?.startsWith("level:"));
    expect(levelLines.length).toBe(model.levels().length * 3);
  });

  it("switches a drawing between plan and elevation via syncEmitted and refreshes on wall edits", () => {
    const model = buildModel();
    const elev = { ...makeView("v-south", "South Elevation", "elevation"), elevationDirection: "south" as const };
    model.addView(elev);
    model.setActiveView(elev.id);

    const drawing = new Drawing("d-sec", "SectionTest");
    syncEmitted(drawing, model, "Switch Elevation");
    const before = [...drawing.modelSpace().all()];
    expect(before.some((e) => e.generatedBy?.startsWith("level:"))).toBe(true);
    expect(before.some((e) => e.generatedBy?.startsWith("grid:view:"))).toBe(true);

    // Raise wall height and verify projection refreshes cleanly
    const wall = model.elementsOfCategory("wall")[0]!;
    wall.parameters.height = 4500;
    const res = syncEmitted(drawing, model, "Raise Wall");
    expect(res.added + res.changed + res.removed).toBeGreaterThan(0);
  });
});
