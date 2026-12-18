/**
 * View-owned annotation (spec.md §13, plan.md B8) — **Phase 3, slice 3.**
 *
 * ⚠ **Phase 3's gate is at the bottom of this file**, and it is `plan.md` §8's sentence: *"a
 * real permit-set drawing comes out of the model. Not a screenshot of a view — an issuable
 * sheet with a titleblock, at scale, dimensioned and tagged."*
 */

import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import { ElementModel } from "../element/model";
import { assignSpecToType } from "../element/specLink";
import { createStarterSpecDocument } from "../io/csiStarter";
import { IdMinter } from "../element/ids";
import { syncEmitted, resetSyncBaseline } from "../element/sync";
import { ModelDocumentSchema, fromDocument, toDocument, totalDrops } from "../io/ambd";
import { annotateView } from "./annotate";
import { resolveReference, tagContent, isOverridden, type Dimension, type Tag } from "./annotation";
import { makeSheet, titleblockFields, type Titleblock } from "./sheet";
import { makeView, paperToModel, scaleLabel } from "./view";
import type { Element } from "../element/element";

let model: ElementModel;
let minter: IdMinter;
let ground: string;
let wallType: string;
let doorType: string;
let view: ReturnType<typeof makeView>;

function addWall(from: { x: number; y: number }, to: { x: number; y: number }): Element {
  const e: Element = {
    id: minter.next(),
    category: "wall",
    typeId: wallType,
    host: { kind: "level", id: ground },
    level: ground,
    location: { kind: "line", start: from, end: to },
    parameters: {},
  };
  expect(model.addElement(e)).toBeNull();
  return e;
}

beforeEach(() => {
  resetSyncBaseline();
  minter = new IdMinter("ann");
  model = new ElementModel(minter);
  ground = minter.next();
  model.addLevel({ id: ground, name: "Ground", elevation: 0, story: true, generatesPlan: true });
  wallType = minter.next();
  model.addType({
    id: wallType,
    category: "wall",
    name: "Generic 200",
    parameters: [],
    values: { thickness: 200 },
  });
  doorType = minter.next();
  model.addType({
    id: doorType,
    category: "door",
    name: "900 × 2100",
    parameters: [],
    values: { width: 900 },
  });
  view = makeView(minter.next(), "Ground Plan", "plan", ground);
  model.addView(view);
  model.setActiveView(view.id);
});

describe("§13.2 — a dimension measures ELEMENTS, not points", () => {
  it("⚠ follows the wall when the wall moves", () => {
    // The whole claim of §13.2. A dimension that stored coordinates would read 5000 after the
    // wall became 9000 — a drawing that says something false, which §0.6 calls an Error and is
    // the worst thing a drawing set can contain.
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const dim: Dimension = {
      kind: "dimension",
      id: minter.next(),
      viewId: view.id,
      from: { elementId: wall.id, at: "start" },
      to: { elementId: wall.id, at: "end" },
      offsetMm: 10,
    };
    model.addAnnotation(dim);

    const measured = () => {
      const e = annotateView(model, view).entities.find((x) => x.id === `${dim.id}:dim`);
      return Math.round((e as { measurement: number }).measurement);
    };
    expect(measured()).toBe(5000);

    wall.location = { kind: "line", start: { x: 0, y: 0 }, end: { x: 9000, y: 0 } };
    expect(measured()).toBe(9000);
    // ⚠ And nothing about the dimension itself changed — it stores references, not numbers.
    expect(JSON.stringify(dim)).not.toContain("5000");
    expect(JSON.stringify(dim)).not.toContain("9000");
  });

  it("⚠ REPORTS a deleted reference and keeps the dimension (§13.2)", () => {
    // "Not silently deleted and not left pointing at nothing. Both alternatives lose
    // information the drafter needs." §0.6's `orphanedDimension` is a WARNING — it has existed
    // in `issue.ts` since Phase 1 with nothing raising it until now.
    const a = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const b = addWall({ x: 0, y: 3000 }, { x: 5000, y: 3000 });
    const dim: Dimension = {
      kind: "dimension",
      id: minter.next(),
      viewId: view.id,
      from: { elementId: a.id, at: "start" },
      to: { elementId: b.id, at: "start" },
      offsetMm: 10,
    };
    model.addAnnotation(dim);
    expect(annotateView(model, view).issues).toEqual([]);

    model.deleteElement(b.id);
    const after = annotateView(model, view);
    expect(after.issues).toHaveLength(1);
    expect(after.issues[0].kind).toBe("orphanedDimension");
    expect(after.issues[0].message).toContain("is gone");
    // ⚠ Kept in the model, not deleted.
    expect(model.annotation(dim.id)).toBeDefined();
  });

  it("⚠ marks an overridden dimension, which §13.2 calls the most dangerous object", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const dim: Dimension = {
      kind: "dimension",
      id: minter.next(),
      viewId: view.id,
      from: { elementId: wall.id, at: "start" },
      to: { elementId: wall.id, at: "end" },
      offsetMm: 10,
      textOverride: "5100",
    };
    model.addAnnotation(dim);
    expect(isOverridden(dim)).toBe(true);
    const issues = annotateView(model, view).issues;
    expect(issues[0].message).toContain("rather than what it measures");
    expect(issues[0].message).toContain("5000");
  });

  it("resolves a hosted element's centre — §5.1's dimension to a door", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 6000, y: 0 });
    const door: Element = {
      id: minter.next(),
      category: "door",
      typeId: doorType,
      host: { kind: "element", id: wall.id },
      level: ground,
      parameters: { distance: 3000, mark: "D01" },
    };
    expect(model.addElement(door)).toBeNull();
    expect(resolveReference(model, { elementId: door.id, at: "centre" })).toEqual({ x: 3000, y: 0 });
  });
});

describe("§13.3 — a tag READS, it never stores", () => {
  it("shows the element's parameter, instance before type", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const door: Element = {
      id: minter.next(),
      category: "door",
      typeId: doorType,
      host: { kind: "element", id: wall.id },
      level: ground,
      parameters: { distance: 2000, mark: "D01" },
    };
    model.addElement(door);
    const tag: Tag = {
      kind: "tag",
      id: minter.next(),
      viewId: view.id,
      elementId: door.id,
      parameter: "mark",
      offsetMm: { x: 0, y: 5 },
    };
    expect(tagContent(model, tag)).toBe("D01");
    // §1.2's split: a width is on the TYPE and the tag finds it there.
    expect(tagContent(model, { ...tag, parameter: "width" })).toBe("900");
  });

  it("⚠ cannot disagree with a schedule, because it holds no value", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const tag: Tag = {
      kind: "tag",
      id: minter.next(),
      viewId: view.id,
      elementId: wall.id,
      parameter: "mark",
      offsetMm: { x: 0, y: 5 },
    };
    model.addAnnotation(tag);
    wall.parameters["mark"] = "W1";
    expect(tagContent(model, tag)).toBe("W1");
    wall.parameters["mark"] = "W2";
    // ⚠ The tag never had to be told. §13.3: "an untagged element in a schedule and a tagged
    // one must not disagree, which they cannot, because both read the same parameter."
    expect(tagContent(model, tag)).toBe("W2");
    expect(JSON.stringify(tag)).not.toContain("W1");
  });

  it("reports a tag whose parameter has no value, rather than drawing nothing", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    model.addAnnotation({
      kind: "tag",
      id: minter.next(),
      viewId: view.id,
      elementId: wall.id,
      parameter: "fireRating",
      offsetMm: { x: 0, y: 5 },
    });
    const { issues } = annotateView(model, view);
    expect(issues[0].message).toContain("no value for");
  });
});

describe("§13.1 — annotation is sized in paper units, through one seam", () => {
  it("keeps text the same size on paper at every scale", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    model.addAnnotation({
      kind: "text",
      id: minter.next(),
      viewId: view.id,
      at: { x: 0, y: 0 },
      content: "GROUND FLOOR",
      heightMm: 2.5,
    });
    const heightAt = (scale: number) => {
      view.scale = scale;
      const e = annotateView(model, view).entities.find((x) => x.type === "text");
      return (e as { height: number }).height / scale;
    };
    expect(heightAt(50)).toBeCloseTo(heightAt(200), 9);
    expect(heightAt(100)).toBeCloseTo(2.5, 9);
    expect(wall.id).toBeTruthy();
  });
});

describe("⚠ B8 — annotation is VIEW-OWNED", () => {
  it("appears in its own view and nowhere else", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    model.addAnnotation({
      kind: "dimension",
      id: minter.next(),
      viewId: view.id,
      from: { elementId: wall.id, at: "start" },
      to: { elementId: wall.id, at: "end" },
      offsetMm: 10,
    });
    const other = makeView(minter.next(), "Other Plan", "plan", ground);
    model.addView(other);

    expect(annotateView(model, view).entities.length).toBeGreaterThan(0);
    // ⚠ Not a filter — it is what "view-owned" means. The same wall dimensioned in two views
    // is two dimensions, correctly, each following the wall.
    expect(annotateView(model, other).entities).toEqual([]);
  });

  it("dies with its view", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const id = minter.next();
    model.addAnnotation({
      kind: "dimension",
      id,
      viewId: view.id,
      from: { elementId: wall.id, at: "start" },
      to: { elementId: wall.id, at: "end" },
      offsetMm: 10,
    });
    model.deleteView(view.id);
    // A dimension whose view is gone is not orphaned, it is meaningless — there is no drawing
    // for it to live in. §13.2's orphan report is for a deleted ELEMENT, a different loss.
    expect(model.annotation(id)).toBeUndefined();
  });

  it("round-trips, and undoes with the regeneration that made it", () => {
    const drawing = new Drawing("d1", "Ann");
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    syncEmitted(drawing, model, "Baseline");
    const id = minter.next();
    model.addAnnotation({
      kind: "dimension",
      id,
      viewId: view.id,
      from: { elementId: wall.id, at: "start" },
      to: { elementId: wall.id, at: "end" },
      offsetMm: 10,
    });
    syncEmitted(drawing, model, "Dimension");

    const parsed = ModelDocumentSchema.safeParse(JSON.parse(JSON.stringify(toDocument(model, "A"))));
    expect(parsed.success).toBe(true);
    const { model: reopened, drops } = fromDocument(parsed.data!);
    expect(totalDrops(drops)).toBe(0);
    expect(reopened.annotations(view.id)).toHaveLength(1);

    historyFor(drawing).undo();
    expect(model.annotation(id)).toBeUndefined();
  });
});

describe("⚠⚠ PHASE 3's GATE — an issuable sheet, at scale, dimensioned and tagged", () => {
  it("produces one", () => {
    // `plan.md` §8: "a real permit-set drawing comes out of the model. Not a screenshot of a
    // view — an issuable sheet with a titleblock, at scale, dimensioned and tagged."
    const drawing = new Drawing("d1", "Gate");

    // A building.
    const wall = addWall({ x: 0, y: 0 }, { x: 6000, y: 0 });
    const door: Element = {
      id: minter.next(),
      category: "door",
      typeId: doorType,
      host: { kind: "element", id: wall.id },
      level: ground,
      parameters: { distance: 3000, mark: "D01" },
    };
    expect(model.addElement(door)).toBeNull();

    // A view of it, at a scale.
    view.scale = 50;
    expect(scaleLabel(view)).toBe("1 : 50");

    // DIMENSIONED — against the elements, not points.
    model.addAnnotation({
      kind: "dimension",
      id: minter.next(),
      viewId: view.id,
      from: { elementId: wall.id, at: "start" },
      to: { elementId: wall.id, at: "end" },
      offsetMm: 10,
    });
    // TAGGED — reading the door's mark.
    model.addAnnotation({
      kind: "tag",
      id: minter.next(),
      viewId: view.id,
      elementId: door.id,
      parameter: "mark",
      offsetMm: { x: 0, y: 5 },
    });

    // A titleblock, and a sheet the view is placed on.
    const tb: Titleblock = {
      id: minter.next(),
      name: "A1",
      size: "A1",
      fields: ["sheetNumber", "sheetName", "projectName", "scale"],
    };
    model.addTitleblock(tb);
    model.project = { ...model.project, name: "Riverside House", number: "2401" };
    const sheet = makeSheet(minter.next(), "A-101", "Ground Floor Plan");
    sheet.titleblockId = tb.id;
    sheet.viewports = [
      { id: minter.next(), viewId: view.id, at: { x: 420, y: 297 }, showTitle: true },
    ];
    model.addSheet(sheet);

    // Regenerate: the drawing now holds the building AND its annotation.
    const sync = syncEmitted(drawing, model, "Gate");
    expect(sync.reports).toEqual([]);
    const drawn = [...drawing.modelSpace().all()];
    expect(drawn.some((e) => e.type === "dimension"), "the sheet is dimensioned").toBe(true);
    expect(
      drawn.some((e) => e.type === "text" && (e as { content: string }).content === "D01"),
      "the sheet is tagged, and the tag READ the mark",
    ).toBe(true);

    // The titleblock reads rather than stores, and reports what is missing.
    const fields = titleblockFields(tb, sheet, model.project, scaleLabel(view));
    expect(fields.find((f) => f.field === "projectName")?.value).toBe("Riverside House");
    expect(fields.find((f) => f.field === "scale")?.value).toBe("1 : 50");
    expect(fields.find((f) => f.field === "sheetNumber")?.value).toBe("A-101");

    // ⚠ At scale, in paper units: the dimension's offset is 10 mm on the sheet.
    expect(paperToModel(10, view)).toBe(500);

    // ⚠ AND THE MODEL IS STILL THE ONLY SOURCE. Move the wall and the sheet's dimension
    // follows, because nothing on the sheet holds a number.
    wall.location = { kind: "line", start: { x: 0, y: 0 }, end: { x: 8000, y: 0 } };
    syncEmitted(drawing, model, "Move");
    const dim = [...drawing.modelSpace().all()].find((e) => e.type === "dimension");
    expect(Math.round((dim as { measurement: number }).measurement)).toBe(8000);
  });

  it("⚠ states what the gate still does NOT include", () => {
    // Honest scope, as a test so it is a decision somebody can see. §12.5's plot to PDF is the
    // one thing between this and an issued set; §12.4's revisions and §13.6's keynotes are
    // real gaps. `ROADMAP.md` carries all three.
    const sheet = makeSheet("s1", "A-101", "Plan");
    expect(Object.keys(sheet)).not.toContain("clouds");
    expect(model.annotations().every((a) => a.kind !== "keynote" as string)).toBe(true);
  });

  it("emits a callout box, leader shoulder, and arrowhead lines for offset keynote tags", () => {
    model.setSpec(createStarterSpecDocument("Keynote Test", "KN-01"));
    assignSpecToType(model, wallType, "spec:04-20-00");
    const wall = addWall({ x: 0, y: 0 }, { x: 4000, y: 0 });
    model.addAnnotation({
      kind: "tag",
      id: "kn-1",
      viewId: view.id,
      elementId: wall.id,
      parameter: "keynote",
      offsetMm: { x: 25, y: 25 },
    });
    const emitted = annotateView(model, view).entities;
    expect(emitted.some((e) => e.id === "kn-1:tag" && e.type === "text")).toBe(true);
    expect(emitted.some((e) => e.id === "kn-1:box" && e.type === "polyline")).toBe(true);
    expect(emitted.some((e) => e.id === "kn-1:ldr0" && e.type === "line")).toBe(true);
    expect(emitted.some((e) => e.id === "kn-1:arr0" && e.type === "line")).toBe(true);
    expect(emitted.some((e) => e.id === "kn-1:arr1" && e.type === "line")).toBe(true);
  });
});
