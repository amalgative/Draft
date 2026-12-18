/**
 * Rooms (spec.md §9.1) — **Phase 4, slice 2.**
 *
 * ⚠ **§9.1's sharpest sentence is what most of this file tests:** an unenclosed room *"is not
 * silently given the area of the whole floor plate — which is the classic failure and it
 * produces confident wrong numbers."* So the interesting assertions are all about what the
 * product REFUSES to say.
 *
 * ⚠ **The inset direction and the core-face side are pinned by AREAS, not by reading the
 * code.** Both are sign conventions I reasoned about while writing them, which is the exact
 * shape of the mistake the revision cloud's bulge made two slices ago.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { regenerate } from "./solve";
import { insetLoop, wallGaps } from "./enclosure";
import { floorArea } from "./floor";
import { LAYERS_PARAMETER, writeLayers } from "./wallType";
import { BOUNDING_PARAMETER, bounds, resolveRoom, roomLabel } from "./room";
import type { Element } from "./element";
import type { Point } from "../../engine/viewport/camera";

let currentModel: ElementModel;
const activeModel = () => currentModel;
const setModel = (m: ElementModel) => {
  currentModel = m;
};
function createRoom(point: Point, name: string, number: string): { element: Element } | { refused: string } {
  const m = currentModel;
  const level = m.activeLevel() ?? m.levels()[0];
  if (!level) return { refused: "no level" };
  let roomType = m.types().find((t) => t.category === "room");
  if (!roomType) {
    const typeId = m.mint();
    roomType = { id: typeId, category: "room", name: "Room", parameters: [], values: {} };
    m.addType(roomType);
  }
  const el: Element = {
    id: m.mint(),
    category: "room",
    typeId: roomType.id,
    host: { kind: "level", id: level.id },
    level: level.id,
    location: { kind: "line", start: { ...point }, end: { ...point } },
    parameters: { name, number },
  };
  const refusal = m.addElement(el);
  return refusal ? { refused: refusal } : { element: el };
}

let model: ElementModel;
let minter: IdMinter;
let ground: string;

/** A wall type with the given stack. */
function typeWith(layers: { material: string; thickness: number; function: "structure" | "finish" }[]) {
  const id = model.mint();
  model.addType({
    id,
    category: "wall",
    name: `T${id}`,
    parameters: [{ name: LAYERS_PARAMETER, kind: "text", binding: "type" }],
    values: { [LAYERS_PARAMETER]: writeLayers(layers) },
  });
  return id;
}

function wall(a: Point, b: Point, typeId: string, params: Record<string, boolean> = {}): Element {
  const element: Element = {
    id: model.mint(),
    category: "wall",
    typeId,
    host: { kind: "level", id: ground },
    level: ground,
    location: { kind: "line", start: a, end: b },
    parameters: { ...params },
  };
  model.addElement(element);
  return element;
}

/** Four walls of one type enclosing (0,0)–(w,h), drawn counter-clockwise. */
function box(w: number, h: number, typeId: string): void {
  const c: Point[] = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  for (let i = 0; i < 4; i++) wall(c[i], c[(i + 1) % 4], typeId);
}

beforeEach(() => {
  minter = new IdMinter("rm");
  model = new ElementModel(minter);
  setModel(model);
  ground = minter.next();
  model.addLevel({ id: ground, name: "Ground", elevation: 0, story: true, generatesPlan: true });
});

describe("§9.1 — a room computes its own area", () => {
  it("measures to the FINISH FACE by default", () => {
    // 6000 × 4000 between wall centres, 200 walls → 5800 × 3800 to the finish faces.
    box(6000, 4000, typeWith([{ material: "Block", thickness: 200, function: "structure" }]));
    const made = createRoom({ x: 3000, y: 2000 }, "Kitchen", "101");
    if ("refused" in made) throw new Error(made.refused);

    const r = resolveRoom(activeModel(), made.element);
    expect(r.area! / 1e6).toBeCloseTo((5800 * 3800) / 1e6, 6);
  });

  it("⚠ measures to WALL CENTRE when the project says so — and the number CHANGES", () => {
    // The point of the project-wide rule: it is not decoration, it changes what is scheduled.
    box(6000, 4000, typeWith([{ material: "Block", thickness: 200, function: "structure" }]));
    const made = createRoom({ x: 3000, y: 2000 }, "Kitchen", "101");
    if ("refused" in made) throw new Error(made.refused);

    activeModel().project.boundaryRule = "wallCentre";
    expect(resolveRoom(activeModel(), made.element).area! / 1e6).toBeCloseTo(24, 6);
    activeModel().project.boundaryRule = "finishFace";
    expect(resolveRoom(activeModel(), made.element).area! / 1e6).toBeCloseTo(22.04, 6);
  });

  it("⚠ measures to CORE FACE past a finish layer, on the ROOM's side", () => {
    // A deliberately LOPSIDED stack: 100 structure with a 50 finish on ONE side only, so a
    // wrong side is a different number rather than the same one by symmetry. Total 150; from
    // the exterior face the core runs 50→150.
    box(
      6000,
      4000,
      typeWith([
        { material: "Plaster", thickness: 50, function: "finish" },
        { material: "Block", thickness: 100, function: "structure" },
      ]),
    );
    const made = createRoom({ x: 3000, y: 2000 }, "Kitchen", "101");
    if ("refused" in made) throw new Error(made.refused);

    activeModel().project.boundaryRule = "coreFace";
    const area = resolveRoom(activeModel(), made.element).area!;

    // ⚠ Asserted as a NUMBER derived from the drawing, not from the implementation: walls run
    // counter-clockwise with the loop, so the room lies on each wall's `+perp` (exterior)
    // side, whose core face is 150/2 − 50 = 25 in from the centre line. 5950 × 3950.
    expect(area / 1e6).toBeCloseTo((5950 * 3950) / 1e6, 6);
    // …and it is genuinely between the other two rules, which is the sanity check that would
    // catch an inset applied the wrong way entirely.
    activeModel().project.boundaryRule = "finishFace";
    const finish = resolveRoom(activeModel(), made.element).area!;
    activeModel().project.boundaryRule = "wallCentre";
    const centre = resolveRoom(activeModel(), made.element).area!;
    expect(finish).toBeLessThan(area);
    expect(area).toBeLessThan(centre);
  });

  it("⚠ insets from an UNEDITED wall's generic stack, not from nothing", () => {
    // ⚠ **The bug the app found and the suite did not.** A wall nobody has edited has no
    // authored layer stack and still DRAWS 100 thick, from `solve.ts`'s generic fallback.
    // §9.1's measurement read the authored stack alone, got an empty list, and inset by ZERO —
    // so a room reported its centre-line area while claiming to be measured to the finish face.
    // That is §9.1's "confident wrong numbers", reached by a route §9.1 does not describe.
    // Both now go through `resolvedStack`.
    const bare = model.mint();
    model.addType({
      id: bare,
      category: "wall",
      name: "Unedited",
      parameters: [{ name: LAYERS_PARAMETER, kind: "text", binding: "type" }],
      values: {},
    });
    box(6000, 4000, bare);
    const made = createRoom({ x: 3000, y: 2000 }, "Kitchen", "101");
    if ("refused" in made) throw new Error(made.refused);

    const area = resolveRoom(activeModel(), made.element).area!;
    // 100 thick → 50 in from each centre line → 5900 × 3900. NOT 6000 × 4000.
    expect(area / 1e6).toBeCloseTo((5900 * 3900) / 1e6, 6);
    expect(area / 1e6).not.toBeCloseTo(24, 6);
  });

  it("insets each edge by ITS OWN wall's thickness", () => {
    // A room with one thick wall. A single global offset would get three sides right and one
    // wrong, which is the bug this shape exists to catch.
    const thin = typeWith([{ material: "Stud", thickness: 100, function: "structure" }]);
    const thick = typeWith([{ material: "Block", thickness: 400, function: "structure" }]);
    wall({ x: 0, y: 0 }, { x: 6000, y: 0 }, thick);
    wall({ x: 6000, y: 0 }, { x: 6000, y: 4000 }, thin);
    wall({ x: 6000, y: 4000 }, { x: 0, y: 4000 }, thin);
    wall({ x: 0, y: 4000 }, { x: 0, y: 0 }, thin);

    const made = createRoom({ x: 3000, y: 2000 }, "Hall", "102");
    if ("refused" in made) throw new Error(made.refused);
    // Height: 4000 − 200 (thick, bottom) − 50 (thin, top) = 3750. Width: 6000 − 50 − 50 = 5900.
    expect(resolveRoom(activeModel(), made.element).area! / 1e6).toBeCloseTo(
      (5900 * 3750) / 1e6,
      6,
    );
  });

  it("computes volume from the level above, and NULL when there is none", () => {
    box(6000, 4000, typeWith([{ material: "Block", thickness: 200, function: "structure" }]));
    const made = createRoom({ x: 3000, y: 2000 }, "Kitchen", "101");
    if ("refused" in made) throw new Error(made.refused);

    // ⚠ No level above → NO volume, rather than a guessed 3 m. A top-floor room's volume
    // genuinely depends on the roof, and a guess would be a confident wrong number.
    expect(resolveRoom(activeModel(), made.element).volume).toBeNull();

    activeModel().addLevel({
      id: minter.next(),
      name: "First",
      elevation: 3000,
      story: true,
      generatesPlan: true,
    });
    const r = resolveRoom(activeModel(), made.element);
    expect(r.volume! / 1e9).toBeCloseTo((r.area! * 3000) / 1e9, 6);
  });
});

describe("⚠ §9.1 — an unenclosed room has NO area, and says where the gap is", () => {
  it("reports rather than measuring the floor plate", () => {
    // Three sides of a rectangle. ⚠ The failure §9.1 names: handed the plate's area, this
    // would report a confident wrong number that goes straight onto a schedule.
    const t = typeWith([{ material: "Block", thickness: 200, function: "structure" }]);
    wall({ x: 0, y: 0 }, { x: 6000, y: 0 }, t);
    wall({ x: 6000, y: 0 }, { x: 6000, y: 4000 }, t);
    wall({ x: 6000, y: 4000 }, { x: 0, y: 4000 }, t);

    const made = createRoom({ x: 3000, y: 2000 }, "Kitchen", "101");
    if ("refused" in made) throw new Error(made.refused);
    const r = resolveRoom(activeModel(), made.element);

    expect(r.area).toBeNull();
    expect(r.volume).toBeNull();
    expect(r.loop).toBeNull();
    expect(r.issue?.kind).toBe("unenclosedRoom");
    // §9.1: "with the marker at the gap … showing where the gap is."
    expect(r.issue?.at).toBeDefined();
    expect(r.issue?.message).toContain("NO area");
  });

  it("points the marker at a dangling wall end", () => {
    const t = typeWith([{ material: "Block", thickness: 200, function: "structure" }]);
    wall({ x: 0, y: 0 }, { x: 6000, y: 0 }, t);
    wall({ x: 6000, y: 0 }, { x: 6000, y: 4000 }, t);
    const gaps = wallGaps(model, { x: 3000, y: 2000 });
    expect(gaps.length).toBeGreaterThan(0);
    // Nearest first, so the marker lands on the end closest to where the drafter is looking.
    const d = (p: Point) => Math.hypot(p.x - 3000, p.y - 2000);
    expect(d(gaps[0])).toBeLessThanOrEqual(d(gaps[gaps.length - 1]));
  });

  it("⚠ the room is KEPT, not deleted", () => {
    // A drafter who places a room before finishing the walls has not made a mistake — they
    // have made a room that is not finished. Deleting it loses the name they typed.
    const made = createRoom({ x: 3000, y: 2000 }, "Kitchen", "101");
    if ("refused" in made) throw new Error(made.refused);
    expect(activeModel().element(made.element.id)).toBeDefined();
    expect(roomLabel(made.element)).toBe("101 Kitchen");
  });

  it("raises the issue through a full regeneration, into §0.6's surface", () => {
    // `unenclosedRoom` had sat in `ISSUE_KINDS` since Phase 1 with nothing raising it.
    const made = createRoom({ x: 3000, y: 2000 }, "Kitchen", "101");
    if ("refused" in made) throw new Error(made.refused);
    const { issues } = regenerate(activeModel());
    expect(issues.map((i) => i.kind)).toContain("unenclosedRoom");
  });

  it("⚠ has no area when the walls are thicker than the space between them", () => {
    // A 100 mm cupboard between two 300 mm walls. Reported rather than given the centre-line
    // area, which would be a number measured to a different rule from every other room.
    const t = typeWith([{ material: "Block", thickness: 600, function: "structure" }]);
    box(400, 400, t);
    const made = createRoom({ x: 200, y: 200 }, "Cupboard", "103");
    if ("refused" in made) throw new Error(made.refused);
    const r = resolveRoom(activeModel(), made.element);
    expect(r.area).toBeNull();
    expect(r.issue?.message).toContain("thicker than the space");
  });
});

describe("⚠ §9.1 — whether an element bounds is a PARAMETER on the element", () => {
  it("walls bound by default, railings do not", () => {
    const base = { id: "x", typeId: "t", host: { kind: "level" as const, id: "l" }, level: "l" };
    expect(bounds({ ...base, category: "wall", parameters: {} } as Element)).toBe(true);
    expect(bounds({ ...base, category: "curtainWall", parameters: {} } as Element)).toBe(true);
    // §9.1 names it: a room measured to its handrails is a balcony reported as a room.
    expect(bounds({ ...base, category: "railing", parameters: {} } as Element)).toBe(false);
  });

  it("⚠ the PARAMETER overrides the default in both directions", () => {
    // What makes it a property of the element rather than of its category — §9.1's own words.
    const base = { id: "x", typeId: "t", host: { kind: "level" as const, id: "l" }, level: "l" };
    expect(
      bounds({ ...base, category: "wall", parameters: { [BOUNDING_PARAMETER]: false } } as Element),
    ).toBe(false);
    expect(
      bounds({
        ...base,
        category: "railing",
        parameters: { [BOUNDING_PARAMETER]: true },
      } as Element),
    ).toBe(true);
  });

  it("⚠ a NON-bounding wall does not close a room", () => {
    // The end-to-end consequence, and the only test here that would catch the predicate being
    // accepted and then ignored.
    const t = typeWith([{ material: "Block", thickness: 200, function: "structure" }]);
    const c: Point[] = [
      { x: 0, y: 0 },
      { x: 6000, y: 0 },
      { x: 6000, y: 4000 },
      { x: 0, y: 4000 },
    ];
    for (let i = 0; i < 3; i++) wall(c[i], c[i + 1], t);
    wall(c[3], c[0], t, { [BOUNDING_PARAMETER]: false });

    const made = createRoom({ x: 3000, y: 2000 }, "Kitchen", "101");
    if ("refused" in made) throw new Error(made.refused);
    expect(resolveRoom(activeModel(), made.element).area).toBeNull();
  });
});

describe("the inset itself", () => {
  it("⚠ moves edges INWARD, pinned by a known area", () => {
    // The sign convention, asserted as a fact rather than restated from the source.
    const square = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 1000, y: 1000 },
      { x: 0, y: 1000 },
    ];
    const inset = insetLoop(square, [100, 100, 100, 100])!;
    expect(floorArea(inset)).toBeCloseTo(800 * 800, 6);
  });

  it("returns null when the inset eats the shape", () => {
    const square = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    expect(insetLoop(square, [200, 200, 200, 200])).toBeNull();
  });
});

describe("rooms survive a save and reopen", () => {
  it("keeps the room and the PROJECT-WIDE rule", async () => {
    const { ModelDocumentSchema, fromDocument, toDocument, totalDrops } = await import("../io/ambd");
    box(6000, 4000, typeWith([{ material: "Block", thickness: 200, function: "structure" }]));
    const made = createRoom({ x: 3000, y: 2000 }, "Kitchen", "101");
    if ("refused" in made) throw new Error(made.refused);
    activeModel().project.boundaryRule = "coreFace";

    const parsed = ModelDocumentSchema.safeParse(
      JSON.parse(JSON.stringify(toDocument(activeModel(), "R"))),
    );
    expect(parsed.success).toBe(true);
    const { model: reopened, drops } = fromDocument(parsed.data!);
    expect(totalDrops(drops)).toBe(0);

    // ⚠ The RULE has to survive, or a reopened project measures its rooms differently from the
    // one that saved it — and the areas on an issued schedule stop matching the model.
    expect(reopened.project.boundaryRule).toBe("coreFace");
    expect(reopened.elementsOfCategory("room")).toHaveLength(1);
  });

  it("⚠ a file written before rooms existed still opens, with the default rule", async () => {
    const { ModelDocumentSchema, fromDocument, toDocument } = await import("../io/ambd");
    const doc = JSON.parse(JSON.stringify(toDocument(model, "Old"))) as Record<string, unknown>;
    delete (doc.project as Record<string, unknown>).boundaryRule;
    const parsed = ModelDocumentSchema.safeParse(doc);
    expect(parsed.success).toBe(true);
    expect(fromDocument(parsed.data!).model.project.boundaryRule).toBe("finishFace");
  });
});
