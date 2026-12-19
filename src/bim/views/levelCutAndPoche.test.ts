import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { defaultLevels } from "../element/datum/level";
import { regenerate } from "../element/solve";
import { syncEmitted } from "../element/sync";
import { ModelDocumentSchema, toDocument, fromDocument } from "../io/ambd";
import {
  applyViewTemplate,
  BUILT_VIEW_TYPES,
  DEFAULT_PLAN_VIEW_RANGE,
  DEFAULT_RCP_VIEW_RANGE,
  makeView,
  resolveViewPocheStyle,
  viewRefusal,
} from "./view";
import { applyViewGraphics, resolveView } from "./query";
import { makeSheet } from "./sheet";
import { publishSheet } from "./publish";
import type { HatchEntity } from "../../engine/scene/entity";

function makeTwoStoryModel() {
  const model = new ElementModel(new IdMinter("lcp"));
  const levels = defaultLevels(() => model.mint());
  for (const l of levels) model.addLevel(l);
  const l0 = levels[0]!;
  const l1 = levels[1]!;

  const wallType = model.mint();
  model.addType({ id: wallType, category: "wall", name: "Std Wall", parameters: [], values: { thickness: 200 } });
  const colType = model.mint();
  model.addType({ id: colType, category: "column", name: "C1", parameters: [], values: { width: 400, depth: 400 } });
  const doorType = model.mint();
  model.addType({ id: doorType, category: "door", name: "D1", parameters: [], values: { width: 1000, height: 2100 } });
  const ceilType = model.mint();
  model.addType({ id: ceilType, category: "ceiling", name: "Gyp", parameters: [], values: { thickness: 50, offset: 2600 } });
  const floorType = model.mint();
  model.addType({ id: floorType, category: "floor", name: "Slab", parameters: [], values: { thickness: 200 } });
  const gridX = model.mint();
  model.addGrid({
    id: gridX,
    name: "A",
    sequence: "letter",
    start: { x: 1000, y: -1000 },
    end: { x: 1000, y: 5000 },
    bubbleStart: true,
    bubbleEnd: false,
    bottomLevelId: null,
    topLevelId: null,
  });
  const gridY = model.mint();
  model.addGrid({
    id: gridY,
    name: "1",
    sequence: "number",
    start: { x: -1000, y: 1000 },
    end: { x: 5000, y: 1000 },
    bubbleStart: true,
    bubbleEnd: false,
    bottomLevelId: null,
    topLevelId: null,
  });

  const w0 = model.mint();
  model.addElement({
    id: w0,
    category: "wall",
    typeId: wallType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
    parameters: {},
  });
  const d0 = model.mint();
  model.addElement({
    id: d0,
    category: "door",
    typeId: doorType,
    host: { kind: "element", id: w0 },
    level: l0.id,
    parameters: { distance: 3000 },
  });
  const c0 = model.mint();
  model.addElement({
    id: c0,
    category: "column",
    typeId: colType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    parameters: { gridA: gridX, gridB: gridY },
  });
  const f0 = model.mint();
  model.addElement({
    id: f0,
    category: "floor",
    typeId: floorType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: {
      kind: "boundary",
      points: [
        { x: 0, y: 0 },
        { x: 6000, y: 0 },
        { x: 6000, y: 4000 },
        { x: 0, y: 4000 },
      ],
    },
    parameters: {},
  });
  const ceil0 = model.mint();
  model.addElement({
    id: ceil0,
    category: "ceiling",
    typeId: ceilType,
    host: { kind: "level", id: l0.id },
    level: l0.id,
    location: {
      kind: "boundary",
      points: [
        { x: 0, y: 0 },
        { x: 6000, y: 0 },
        { x: 6000, y: 4000 },
        { x: 0, y: 4000 },
      ],
    },
    parameters: {},
  });

  // Upper level wall (for Trace Underlay test)
  const w1 = model.mint();
  model.addElement({
    id: w1,
    category: "wall",
    typeId: wallType,
    host: { kind: "level", id: l1.id },
    level: l1.id,
    location: { kind: "line", start: { x: 0, y: 4000 }, end: { x: 6000, y: 4000 } },
    parameters: {},
  });

  return { model, l0, l1, w0, d0, c0, f0, ceil0, w1 };
}

describe("BIM level cut, RCP, Trace Underlay & cut pochè", () => {
  it("classifies cut, projection, beyond, overhead, and underlay roles", () => {
    const { model, l0, l1, w0, f0, ceil0, w1 } = makeTwoStoryModel();
    const l1Plan = makeView("v-l1", "L1 Plan", "plan", l1.id);
    l1Plan.viewRange = { ...DEFAULT_PLAN_VIEW_RANGE };
    l1Plan.underlayLevelId = l0.id;

    const res1 = resolveView(model, l1Plan, [], viewRefusal(l1Plan));
    expect(res1.refusal).toBeNull();
    expect(res1.cutRoles.get(w1)).toBe("cut");
    expect(res1.cutRoles.get(f0)).toBe("underlay");
    expect(res1.graphics.get(f0)?.transparency).toBeCloseTo(0.55, 5);
    expect(res1.graphics.get(f0)?.halftone).toBe(true);

    const l0Plan = makeView("v-l0", "L0 Plan", "plan", l0.id);
    l0Plan.viewRange = { topMm: 2900, cutPlaneMm: 1200, bottomMm: 0, viewDepthMm: -500 };
    const res0 = resolveView(model, l0Plan, [], viewRefusal(l0Plan));
    expect(res0.cutRoles.get(w0)).toBe("cut");
    expect(res0.cutRoles.get(f0)).toBe("projection");
    expect(res0.cutRoles.get(ceil0)).toBe("overhead");
    expect(res0.graphics.get(ceil0)?.linetype).toBe("DASHED");

    const applied = applyViewGraphics(
      [{ id: "t1", generatedBy: `element:${f0}`, color: "#ffffff" }],
      res1.graphics,
    );
    expect(applied[0]?.color).toBe("#64748b");
    expect((applied[0] as { transparency?: number }).transparency).toBeCloseTo(0.55, 5);
  });

  it("supports reflectedCeilingPlan views looking up from cut plane", () => {
    expect(BUILT_VIEW_TYPES.has("reflectedCeilingPlan")).toBe(true);
    const { model, l0, w0, ceil0, f0 } = makeTwoStoryModel();
    const rcp = makeView("v-rcp", "L0 RCP", "reflectedCeilingPlan", l0.id);
    rcp.viewRange = { ...DEFAULT_RCP_VIEW_RANGE };
    expect(viewRefusal(rcp)).toBeNull();

    const res = resolveView(model, rcp, [], viewRefusal(rcp));
    expect(res.cutRoles.get(w0)).toBe("cut");
    expect(res.cutRoles.get(ceil0)).toBe("projection");
    expect(res.cutRoles.has(f0)).toBe(false);
  });

  it("emits solid/hatch cut pochè on cut walls (skipping door spans) and columns with precedence", () => {
    const { model, l0, w0, c0 } = makeTwoStoryModel();
    const view = makeView("v-plan", "L0 Plan", "plan", l0.id);
    view.viewRange = { ...DEFAULT_PLAN_VIEW_RANGE };
    model.addView(view);
    model.setActiveView(view.id);

    // Precedence: print > view > project
    expect(resolveViewPocheStyle(view, "none")).toBe("none");
    model.project.cutPocheDefault = "solid";
    expect(resolveViewPocheStyle(view, model.project.cutPocheDefault)).toBe("solid");
    view.pocheStyle = "hatch";
    expect(resolveViewPocheStyle(view, model.project.cutPocheDefault)).toBe("hatch");
    expect(resolveViewPocheStyle(view, model.project.cutPocheDefault, "none")).toBe("none");

    const contents = resolveView(model, view, [], viewRefusal(view));
    const regenSolid = regenerate(model, {
      detailLevel: "coarse",
      scale: 100,
      visible: new Set(contents.elements.map((e) => e.id)),
      cutRoles: contents.cutRoles,
      pocheStyle: "solid",
    });
    const wallHatches = regenSolid.entities.filter(
      (e): e is HatchEntity => e.type === "hatch" && e.id.startsWith(`${w0}:poche.`),
    );
    // Wall has 1 door opening in the middle -> 2 separate pochè quads
    expect(wallHatches).toHaveLength(2);
    expect(wallHatches[0]!.patternName).toBe("SOLID");
    expect(wallHatches[0]!.solidColor).toBe("#3f4654");

    const colHatch = regenSolid.entities.find(
      (e): e is HatchEntity => e.type === "hatch" && e.id === `${c0}:poche`,
    );
    expect(colHatch).toBeDefined();

    const regenHatch = regenerate(model, {
      detailLevel: "medium",
      scale: 100,
      visible: new Set(contents.elements.map((e) => e.id)),
      cutRoles: contents.cutRoles,
      pocheStyle: "hatch",
    });
    const ansiWall = regenHatch.entities.filter(
      (e): e is HatchEntity => e.type === "hatch" && e.id.startsWith(`${w0}:poche.`),
    );
    expect(ansiWall).toHaveLength(2);
    expect(ansiWall[0]!.patternName).toBe("ANSI31");

    const regenNone = regenerate(model, {
      detailLevel: "coarse",
      scale: 100,
      visible: new Set(contents.elements.map((e) => e.id)),
      cutRoles: contents.cutRoles,
      pocheStyle: "none",
    });
    expect(regenNone.entities.some((e) => e.type === "hatch")).toBe(false);
  });

  it("supports print-time pocheOverride in publishSheet without mutating the model", async () => {
    const { model, l0 } = makeTwoStoryModel();
    model.project.cutPocheDefault = "none";
    const view = makeView("v-p", "L0 Plan", "plan", l0.id);
    view.viewRange = { ...DEFAULT_PLAN_VIEW_RANGE };
    model.addView(view);
    model.setActiveView(view.id);
    const sheet = makeSheet("sh1", "A101", "Plan");
    sheet.viewports.push({ id: "vp1", viewId: view.id, at: { x: 420, y: 297 }, showTitle: true });
    model.addSheet(sheet);

    const drawing = new Drawing("d1", "Test");
    syncEmitted(drawing, model, "Init");
    expect([...drawing.modelSpace().all()].some((e) => e.type === "hatch")).toBe(false);

    const published = await publishSheet(drawing, model, sheet, [], { pocheOverride: "solid" });
    expect(published.refusal).toBeNull();
    expect(published.pdf && published.pdf.length > 0).toBe(true);
    // Live model and live drawing remain unchanged
    expect(view.pocheStyle).toBeUndefined();
    expect(model.project.cutPocheDefault).toBe("none");
    expect([...drawing.modelSpace().all()].some((e) => e.type === "hatch")).toBe(false);
  });

  it("round-trips new View & ProjectInfo fields through .ambd and applies templates", () => {
    const { model, l0, l1 } = makeTwoStoryModel();
    model.project.cutPocheDefault = "hatch";
    const view = makeView("v-t", "L1 Plan", "plan", l1.id);
    applyViewTemplate(view, "schematicPoche");
    view.underlayLevelId = l0.id;
    model.addView(view);

    expect(view.scale).toBe(200);
    expect(view.detailLevel).toBe("coarse");
    expect(view.pocheStyle).toBe("solid");

    const rcp = makeView("v-r", "L1 RCP", "reflectedCeilingPlan", l1.id);
    model.addView(rcp);

    const doc = toDocument(model, "lcp");
    const reloaded = fromDocument(doc);
    expect(reloaded.model.project.cutPocheDefault).toBe("hatch");
    const rv = reloaded.model.view("v-t");
    expect(rv?.pocheStyle).toBe("solid");
    expect(rv?.underlayLevelId).toBe(l0.id);
    expect(rv?.viewRange).toEqual(DEFAULT_PLAN_VIEW_RANGE);
    expect(reloaded.model.view("v-r")?.type).toBe("reflectedCeilingPlan");

    // Legacy document without new fields still loads cleanly
    const legacy = structuredClone(doc) as Record<string, any>;
    delete legacy.project.cutPocheDefault;
    delete legacy.views[0].viewRange;
    delete legacy.views[0].underlayLevelId;
    delete legacy.views[0].pocheStyle;
    const oldReload = fromDocument(ModelDocumentSchema.parse(legacy));
    expect(oldReload.model.project.cutPocheDefault).toBe("none");
    expect(oldReload.model.view("v-t")?.pocheStyle).toBeUndefined();
  });
});
