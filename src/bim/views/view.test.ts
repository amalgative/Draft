/**
 * Views (spec.md §11, plan.md B7) — **Phase 3, slice 1.**
 *
 * The gate for this slice is at the bottom and is deliberately a sentence: **one model draws
 * differently in two views.** That is B7's whole claim, and everything else here supports it.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import { ElementModel } from "../element/model";
import { IdMinter } from "../element/ids";
import { regenerate } from "../element/solve";
import { syncEmitted, resetSyncBaseline } from "../element/sync";
import { LAYERS_PARAMETER, writeLayers } from "../element/wallType";
import { ModelDocumentSchema, fromDocument, toDocument, totalDrops } from "../io/ambd";
import { drawnBoundaries } from "./detail";
import { applyViewGraphics, filterAdmits, resolveView } from "./query";
import { makeView, viewRefusal, type View, type ViewFilter } from "./view";
import type { Element } from "../element/element";

let model: ElementModel;
let minter: IdMinter;
let ground: string;
let first: string;
let wallType: string;
let massType: string;

const layered = () =>
  writeLayers([
    { material: "Brick", thickness: 102.5, function: "finish" },
    { material: "Block", thickness: 200, function: "structure" },
    { material: "Plaster", thickness: 12.5, function: "finish" },
  ]);

function addWall(level: string, from: { x: number; y: number }, to: { x: number; y: number }): Element {
  const e: Element = {
    id: minter.next(),
    category: "wall",
    typeId: wallType,
    host: { kind: "level", id: level },
    level,
    location: { kind: "line", start: from, end: to },
    parameters: {},
  };
  expect(model.addElement(e)).toBeNull();
  return e;
}

function addMass(level: string): Element {
  const e: Element = {
    id: minter.next(),
    category: "mass",
    typeId: massType,
    host: { kind: "level", id: level },
    level,
    location: {
      kind: "boundary",
      points: [
        { x: 0, y: 0 },
        { x: 4000, y: 0 },
        { x: 4000, y: 3000 },
      ],
    },
    parameters: { height: 3000 },
  };
  expect(model.addElement(e)).toBeNull();
  return e;
}

beforeEach(() => {
  resetSyncBaseline();
  minter = new IdMinter("vew");
  model = new ElementModel(minter);
  ground = minter.next();
  model.addLevel({ id: ground, name: "Ground", elevation: 0, story: true, generatesPlan: true });
  first = minter.next();
  model.addLevel({ id: first, name: "First", elevation: 3000, story: true, generatesPlan: true });
  wallType = minter.next();
  model.addType({
    id: wallType,
    category: "wall",
    name: "Cavity 315",
    parameters: [],
    values: { [LAYERS_PARAMETER]: layered() },
  });
  massType = minter.next();
  model.addType({ id: massType, category: "mass", name: "Mass", parameters: [], values: {} });
});

describe("a view is a QUERY, and holds no geometry (B7, §11.1)", () => {
  it("has no geometry field anywhere on it", () => {
    // ⚠ Structural, not a promise. A view that cached what it resolved to would be a copy,
    // and copies go stale — which is what a drawing set exists to prevent.
    const view = makeView("v1", "Ground Plan", "plan", ground);
    const keys = Object.keys(view);
    for (const forbidden of ["entities", "geometry", "elements", "camera", "bounds"]) {
      expect(keys, `a view must not carry ${forbidden}`).not.toContain(forbidden);
    }
  });

  it("resolves the same model differently for two views without touching it", () => {
    addWall(ground, { x: 0, y: 0 }, { x: 5000, y: 0 });
    addWall(first, { x: 0, y: 0 }, { x: 5000, y: 0 });

    const groundPlan = makeView("v1", "Ground", "plan", ground);
    const firstPlan = makeView("v2", "First", "plan", first);
    const a = resolveView(model, groundPlan, [], viewRefusal(groundPlan));
    const b = resolveView(model, firstPlan, [], viewRefusal(firstPlan));

    expect(a.elements).toHaveLength(1);
    expect(b.elements).toHaveLength(1);
    expect(a.elements[0].id).not.toBe(b.elements[0].id);
    // ⚠ And the model is untouched by having been asked.
    expect(model.elements()).toHaveLength(2);
  });

  it("refuses a view type it cannot resolve, BY NAME (§11.2)", () => {
    const drafting = makeView("v3", "Detail Draft 1", "draftingView");
    expect(viewRefusal(drafting)).toContain("draftingView");
    expect(resolveView(model, drafting, [], viewRefusal(drafting)).elements).toEqual([]);
  });

  it("accepts a callout view with a level and cropBox, and refuses one without", () => {
    const bare = makeView("v3b", "Callout Bare", "callout");
    expect(viewRefusal(bare)).toContain("level");
    const noCrop = makeView("v3c", "Callout No Crop", "callout", ground);
    expect(viewRefusal(noCrop)).toContain("crop");
    const valid = makeView("v3d", "Callout Valid", "callout", ground);
    valid.cropBox = { minX: 0, minY: 0, maxX: 2000, maxY: 2000 };
    expect(viewRefusal(valid)).toBeNull();
    expect(valid.detailLevel).toBe("fine");
    expect(valid.scale).toBe(20);
  });

  it("refuses a plan with no level to cut", () => {
    const plan = makeView("v4", "Nowhere", "plan");
    expect(viewRefusal(plan)).toContain("cuts a level");
  });
});

describe("§11.3's filters", () => {
  const filter = (over: Partial<ViewFilter> = {}): ViewFilter => ({
    id: "f1",
    name: "f",
    categories: [],
    typeIds: [],
    hide: false,
    ...over,
  });

  it("⚠ treats an EMPTY clause as no opinion, not as nothing", () => {
    // A half-written filter must not blank the drawing — a drafter would read that as a
    // broken model rather than an unfinished filter.
    const wall = addWall(ground, { x: 0, y: 0 }, { x: 1000, y: 0 });
    expect(filterAdmits(filter(), wall)).toBe(true);
  });

  it("shows only the named categories", () => {
    const wall = addWall(ground, { x: 0, y: 0 }, { x: 1000, y: 0 });
    const mass = addMass(ground);
    expect(filterAdmits(filter({ categories: ["wall"] }), wall)).toBe(true);
    expect(filterAdmits(filter({ categories: ["wall"] }), mass)).toBe(false);
  });

  it("inverts with `hide`, which is §11.4's 'visible at all'", () => {
    const wall = addWall(ground, { x: 0, y: 0 }, { x: 1000, y: 0 });
    expect(filterAdmits(filter({ categories: ["wall"], hide: true }), wall)).toBe(false);
  });

  it("filters on a parameter value — §11.3's fire-strategy plan", () => {
    const wall = addWall(ground, { x: 0, y: 0 }, { x: 1000, y: 0 });
    wall.parameters["fireRating"] = 60;
    const other = addWall(ground, { x: 0, y: 2000 }, { x: 1000, y: 2000 });
    const f = filter({ parameter: { name: "fireRating", equals: 60 } });
    expect(filterAdmits(f, wall)).toBe(true);
    expect(filterAdmits(f, other)).toBe(false);
  });
});

describe("§11.4's overrides are per view and never touch the model", () => {
  it("halftones a category here and nowhere else", () => {
    const wall = addWall(ground, { x: 0, y: 0 }, { x: 5000, y: 0 });
    const halftoned = makeView("v1", "Existing", "plan", ground);
    halftoned.overrides = [{ target: { kind: "category", category: "wall" }, halftone: true }];
    const plain = makeView("v2", "Proposed", "plan", ground);

    expect(resolveView(model, halftoned, [], null).graphics.get(wall.id)?.halftone).toBe(true);
    expect(resolveView(model, plain, [], null).graphics.get(wall.id)).toBeUndefined();
    // ⚠ The element itself carries nothing about how it is drawn.
    expect(JSON.stringify(model.element(wall.id))).not.toContain("halftone");
  });

  it("⚠⚠ REACHES THE EMITTED ENTITIES — the gap that had been ✅ since Phase 3", () => {
    // ⚠ **`resolveView` has computed `graphics` since the view mechanism landed and nothing
    // that draws ever read it.** `sync.ts` took `contents.elements` and ignored
    // `contents.graphics`, so giving one wall type a heavier line changed the answer to
    // `view.resolve` and changed nothing on screen. Found while building §15.1's phases, which
    // specify *"each with its own graphic override"* — a demolition plan would have differed
    // from a proposed plan only in what was hidden.
    const wall = addWall(ground, { x: 0, y: 0 }, { x: 5000, y: 0 });
    const view = makeView("v1", "Heavy", "plan", ground);
    view.overrides = [
      { target: { kind: "category", category: "wall" }, lineWeight: 0.7, lineColor: "#ff0000", linetype: "DASHED" },
    ];
    const contents = resolveView(model, view, [], null);
    const emitted = regenerate(model).entities.filter((e) => e.generatedBy === `element:${wall.id}`);
    expect(emitted.length).toBeGreaterThan(0);
    // Before: every emitted entity is ByLayer, whatever the view says.
    expect(emitted.every((e) => e.lineweight === "ByLayer")).toBe(true);

    const drawn = applyViewGraphics(emitted, contents.graphics);
    expect(drawn.every((e) => e.lineweight === 0.7)).toBe(true);
    expect(drawn.every((e) => e.color === "#ff0000")).toBe(true);
    expect(drawn.every((e) => e.linetype === "DASHED")).toBe(true);
  });

  it("⚠⚠ …AND THE DRAWING GETS IT — through `syncEmitted`, not just through the helper", () => {
    // ⚠⚠ **My first version of the test above called `applyViewGraphics` directly, and deleting
    // the wiring in `sync.ts` changed NO TEST.** That is HANDOFF lesson 1 in its purest form: a
    // helper tested in isolation says nothing about whether anything calls it, and the whole
    // defect being fixed here was *a computed answer nobody consumed*. This one goes through the
    // real path and reads the DRAWING.
    const drawing = new Drawing("d1", "Test");
    const wall = addWall(ground, { x: 0, y: 0 }, { x: 5000, y: 0 });
    const view = makeView("v1", "Heavy", "plan", ground);
    view.overrides = [{ target: { kind: "category", category: "wall" }, lineWeight: 0.7 }];
    model.addView(view);
    model.setActiveView(view.id);

    syncEmitted(drawing, model, "Override");
    const drawn = [...drawing.modelSpace().all()].filter(
      (e) => e.generatedBy === `element:${wall.id}`,
    );
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.every((e) => e.lineweight === 0.7)).toBe(true);
  });

  it("⚠ leaves anything it did not generate alone", () => {
    // A plain line a drafter drew is not the view's to restyle — only what an ELEMENT emitted.
    const wall = addWall(ground, { x: 0, y: 0 }, { x: 5000, y: 0 });
    const view = makeView("v1", "Heavy", "plan", ground);
    view.overrides = [{ target: { kind: "category", category: "wall" }, lineWeight: 0.7 }];
    const graphics = resolveView(model, view, [], null).graphics;
    const plain = { id: "x1", generatedBy: undefined, lineweight: "ByLayer" as const };
    const other = { id: "x2", generatedBy: "node:something", lineweight: "ByLayer" as const };
    const out = applyViewGraphics([plain, other], graphics);
    expect(out[0].lineweight).toBe("ByLayer");
    expect(out[1].lineweight).toBe("ByLayer");
    expect(wall.id).toBeTruthy();
  });

  it("hides an element in one view only", () => {
    addWall(ground, { x: 0, y: 0 }, { x: 5000, y: 0 });
    const hidden = makeView("v1", "Hidden", "plan", ground);
    hidden.overrides = [{ target: { kind: "category", category: "wall" }, hidden: true }];
    expect(resolveView(model, hidden, [], null).elements).toEqual([]);
    expect(resolveView(model, makeView("v2", "Shown", "plan", ground), [], null).elements).toHaveLength(1);
  });

  it("⚠ lets a later override refine an earlier one", () => {
    // §11.4's actual case: halftone the existing building, then pick one wall type back out.
    const wall = addWall(ground, { x: 0, y: 0 }, { x: 5000, y: 0 });
    const f: ViewFilter = { id: "f1", name: "This type", categories: [], typeIds: [wallType], hide: false };
    const view = makeView("v1", "Refined", "plan", ground);
    view.overrides = [
      { target: { kind: "category", category: "wall" }, halftone: true, lineWeight: 0.13 },
      { target: { kind: "filter", filterId: "f1" }, halftone: false },
    ];
    const g = resolveView(model, view, [f], null).graphics.get(wall.id);
    expect(g?.halftone).toBe(false);
    // …and the earlier property it did not mention survives.
    expect(g?.lineWeight).toBe(0.13);
  });
});

describe("§11.5's detail level — a wall at coarse is two lines", () => {
  const layers = [
    { material: "Brick", thickness: 102.5, function: "finish" as const },
    { material: "Block", thickness: 200, function: "structure" as const },
    { material: "Plaster", thickness: 12.5, function: "finish" as const },
  ];

  it("draws two lines at coarse, and every boundary at fine", () => {
    expect(drawnBoundaries(layers, "coarse")).toEqual([0, 3]);
    expect(drawnBoundaries(layers, "fine")).toEqual([0, 1, 2, 3]);
  });

  it("draws the faces and the CORE at medium", () => {
    // ⚠ A reading, not a quotation — §11.5 leaves medium to the element type. The core is
    // what a setting-out dimension measures to, which is what makes medium useful rather
    // than a copy of one neighbour.
    expect(drawnBoundaries(layers, "medium")).toEqual([0, 1, 2, 3]);
    const simple = [layers[0], layers[1]];
    expect(drawnBoundaries(simple, "medium")).toEqual([0, 1, 2]);
  });

  it("⚠ thins the DRAWING and never the model", () => {
    const wall = addWall(ground, { x: 0, y: 0 }, { x: 5000, y: 0 });
    const fine = regenerate(model, { detailLevel: "fine", visible: new Set([wall.id]) });
    const coarse = regenerate(model, { detailLevel: "coarse", visible: new Set([wall.id]) });
    const lines = (r: typeof fine) => r.entities.filter((e) => e.type === "line").length;
    expect(lines(fine)).toBeGreaterThan(lines(coarse));
    // The wall itself is identical either way — its layers are a type property, not a view one.
    expect(model.element(wall.id)?.typeId).toBe(wallType);
  });
});

describe("⚠ a hidden wall still holds up its neighbour's corner", () => {
  it("solves joins on the whole model and thins afterwards", () => {
    // ⚠ **The correctness point of this slice.** If a view filtered before the solve, hiding
    // one wall would change the other's mitre — geometry that depends on which drawing you
    // are looking at, which is B6's failure and B7's "no view contains geometry" at once.
    const a = addWall(ground, { x: 0, y: 0 }, { x: 5000, y: 0 });
    const b = addWall(ground, { x: 5000, y: 0 }, { x: 5000, y: 4000 });

    const both = regenerate(model, { detailLevel: "fine", visible: new Set([a.id, b.id]) });
    const onlyA = regenerate(model, { detailLevel: "fine", visible: new Set([a.id]) });

    const facesOf = (r: typeof both, id: string) =>
      JSON.stringify(r.entities.filter((e) => e.id.startsWith(`${id}:b`)));
    // A's geometry is byte-identical whether or not B is shown.
    expect(facesOf(onlyA, a.id)).toBe(facesOf(both, a.id));
    // …and B is simply absent from the drawing.
    expect(onlyA.entities.some((e) => e.id.startsWith(`${b.id}:`))).toBe(false);
  });
});

describe("§3.6's masses are hidden in plan and shown in 3D", () => {
  it("uses a per-view default rather than a hard-coded rule", () => {
    addMass(ground);
    const plan = makeView("v1", "Ground", "plan", ground);
    const threeD = makeView("v2", "3D", "threeD");
    expect(resolveView(model, plan, [], null).elements).toEqual([]);
    expect(resolveView(model, threeD, [], null).elements).toHaveLength(1);

    // ⚠ And a drafter can override it — §3.6 says "a mass may stay in the model, and often
    // should". Computing it from the view type would make the rule unarguable.
    plan.showMasses = true;
    expect(resolveView(model, plan, [], null).elements).toHaveLength(1);
  });
});

describe("views survive a save and reopen, and an undo", () => {
  it("round-trips views, filters and which one was open", () => {
    const view = makeView(minter.next(), "Ground Plan", "plan", ground);
    view.detailLevel = "coarse";
    model.addView(view);
    const filter: ViewFilter = {
      id: minter.next(),
      name: "Walls only",
      categories: ["wall"],
      typeIds: [],
      hide: false,
    };
    model.addFilter(filter);
    view.filterIds = [filter.id];
    model.setActiveView(view.id);

    const parsed = ModelDocumentSchema.safeParse(JSON.parse(JSON.stringify(toDocument(model, "V"))));
    expect(parsed.success).toBe(true);
    const { model: reopened, drops } = fromDocument(parsed.data!);
    expect(totalDrops(drops)).toBe(0);

    expect(reopened.views()).toHaveLength(1);
    expect(reopened.view(view.id)?.detailLevel).toBe("coarse");
    expect(reopened.filter(filter.id)?.categories).toEqual(["wall"]);
    expect(reopened.activeView()?.id).toBe(view.id);
  });

  it("⚠ a file written before views existed still opens", () => {
    // Forward compatibility, the same discipline `joins` took: a model saved yesterday has no
    // opinion about views, and reading silence as a failure would refuse to open a building
    // over a feature it predates.
    const doc = JSON.parse(JSON.stringify(toDocument(model, "Old"))) as Record<string, unknown>;
    delete doc.views;
    delete doc.filters;
    delete doc.activeViewId;
    const parsed = ModelDocumentSchema.safeParse(doc);
    expect(parsed.success).toBe(true);
    expect(fromDocument(parsed.data!).model.views()).toEqual([]);
  });

  it("takes a created view back on undo", () => {
    const drawing = new Drawing("d1", "Views");
    syncEmitted(drawing, model, "Baseline");
    const view = makeView(minter.next(), "Plan", "plan", ground);
    model.addView(view);
    model.setActiveView(view.id);
    syncEmitted(drawing, model, "View");
    expect(model.views()).toHaveLength(1);

    historyFor(drawing).undo();
    // ⚠ Creating a view is an EDIT. An undo that left it behind would be the same lie the
    // entity-only undo was — and it would leave the drawing showing a view that is gone.
    expect(model.views()).toEqual([]);
    expect(model.activeView()).toBeNull();
  });
});

describe("⚠⚠ PHASE 3 SLICE 1's GATE — one model draws differently in two views", () => {
  it("draws the same building three ways without changing it", () => {
    const drawing = new Drawing("d1", "Gate");
    const wall = addWall(ground, { x: 0, y: 0 }, { x: 6000, y: 0 });
    addWall(first, { x: 0, y: 0 }, { x: 6000, y: 0 });
    addMass(ground);
    const modelBefore = JSON.stringify(model.elements());

    const count = (v: View | null) => {
      model.setActiveView(v ? v.id : null);
      if (v) model.addView(v);
      model.setActiveView(v ? v.id : null);
      syncEmitted(drawing, model, "Gate");
      return [...drawing.modelSpace().all()].length;
    };

    const groundFine = makeView(minter.next(), "Ground fine", "plan", ground);
    groundFine.detailLevel = "fine";
    const groundCoarse = makeView(minter.next(), "Ground coarse", "plan", ground);
    groundCoarse.detailLevel = "coarse";
    const threeD = makeView(minter.next(), "3D", "threeD");

    const fine = count(groundFine);
    const coarse = count(groundCoarse);
    const solid = count(threeD);

    // 1. Detail level changes the drawing.
    expect(coarse).toBeLessThan(fine);
    // 2. The 3D view shows the mass and both levels' walls; the plans show neither.
    expect(solid).toBeGreaterThan(fine);
    // 3. ⚠ And the model is byte-identical throughout — every difference above is a
    //    different QUESTION asked of one building, which is B7 in one assertion.
    expect(JSON.stringify(model.elements())).toBe(modelBefore);
    expect(model.element(wall.id)).toBeDefined();
  });
});
