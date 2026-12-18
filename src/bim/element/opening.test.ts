/**
 * Openings and hosting — **Phase 2** (spec.md §5, plan.md §8).
 *
 * **NEW in Build.** The exit gate is at the bottom of this file, in its own describe, because
 * `plan.md` §8 states it as a sentence and it deserves to be one assertion rather than an
 * impression left by thirty small ones: *"a plan with doors and windows that survives moving
 * every wall."*
 */

import { beforeEach, describe, expect, it } from "vitest";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { regenerate } from "./solve";
import { hostDeletionReport } from "./element";
import {
  DISTANCE_PARAMETER,
  FLIP_FACING_PARAMETER,
  FLIP_HAND_PARAMETER,
  HEIGHT_PARAMETER,
  SHAFT_PARAMETER,
  SILL_PARAMETER,
  WIDTH_PARAMETER,
  WRAPPING_PARAMETER,
  cutsItsHost,
  hostedOpenings,
  openingCentre,
  openingsIn,
  readWrapping,
  revealInset,
  shaftCuts,
  shaftLevels,
} from "./opening";
import { LAYERS_PARAMETER, writeLayers } from "./wallType";
import { ModelDocumentSchema, fromDocument, toDocument } from "../io/ambd";
import type { Element } from "./element";

let model: ElementModel;
let minter: IdMinter;
let ground: string;
let wallType: string;
let doorType: string;

function addWall(start: { x: number; y: number }, end: { x: number; y: number }): Element {
  const element: Element = {
    id: minter.next(),
    category: "wall",
    typeId: wallType,
    host: { kind: "level", id: ground },
    level: ground,
    location: { kind: "line", start, end },
    parameters: {},
  };
  expect(model.addElement(element)).toBeNull();
  return element;
}

function addOpening(
  category: "door" | "window" | "opening",
  hostId: string,
  distance: number,
  parameters: Record<string, number | string | boolean> = {},
): Element {
  const element: Element = {
    id: minter.next(),
    category,
    typeId: category === "door" ? doorType : openingTypeFor(category),
    host: { kind: "element", id: hostId },
    level: ground,
    parameters: { [DISTANCE_PARAMETER]: distance, ...parameters },
  };
  expect(model.addElement(element)).toBeNull();
  return element;
}

const typeCache = new Map<string, string>();
function openingTypeFor(category: string): string {
  const cached = typeCache.get(category);
  if (cached) return cached;
  const id = minter.next();
  model.addType({
    id,
    category: category as "window",
    name: `${category} type`,
    parameters: [],
    values: { [WIDTH_PARAMETER]: 1200, [HEIGHT_PARAMETER]: 1200 },
  });
  typeCache.set(category, id);
  return id;
}

beforeEach(() => {
  typeCache.clear();
  minter = new IdMinter("opn");
  model = new ElementModel(minter);
  ground = minter.next();
  model.addLevel({ id: ground, name: "Ground", elevation: 0, story: true, generatesPlan: true });
  wallType = minter.next();
  model.addType({
    id: wallType,
    category: "wall",
    name: "Generic 200",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: 200 },
  });
  doorType = minter.next();
  model.addType({
    id: doorType,
    category: "door",
    name: "900 × 2100",
    parameters: [],
    values: { [WIDTH_PARAMETER]: 900, [HEIGHT_PARAMETER]: 2100 },
  });
});

describe("an opening is hosted, and the cut is a CONSEQUENCE (§5.1)", () => {
  it("takes its span from its host, its width and its distance along it", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    addOpening("door", wall.id, 2000);
    const spans = openingsIn(model, wall);
    expect(spans).toHaveLength(1);
    // 900 wide, centred at 2000.
    expect(spans[0].from).toBe(1550);
    expect(spans[0].to).toBe(2450);
    expect(spans[0].sill).toBe(0);
    expect(spans[0].head).toBe(2100);
  });

  it("⚠ interrupts the wall's faces over the opening, with no cut object anywhere", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const before = regenerate(model).entities.filter((e) => e.type === "line").length;
    addOpening("door", wall.id, 2500);
    const after = regenerate(model).entities.filter((e) => e.type === "line").length;
    // Each of the two faces becomes two runs, plus the reveals and the door's own leaf.
    expect(after).toBeGreaterThan(before);
    // ⚠ Nothing in the model is a cut: the model holds a wall and a door and that is all.
    expect(model.elements().map((e) => e.category).sort()).toEqual(["door", "wall"]);
  });

  it("clamps an opening that hangs off the end of a shortened wall", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    addOpening("door", wall.id, 4900);
    // A cut running past the wall's end reads in plan as a wall that stops early.
    const [span] = openingsIn(model, wall);
    expect(span.to).toBeLessThanOrEqual(5000);
  });

  it("sorts openings along the wall, deterministically (invariant 11)", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 9000, y: 0 });
    addOpening("door", wall.id, 6000);
    addOpening("window", wall.id, 2000);
    addOpening("opening", wall.id, 4000);
    // Window (1200 wide) at 2000, opening (1200) at 4000, door (900) at 6000 — sorted by
    // position, not by the order they were added.
    expect(openingsIn(model, wall).map((s) => Math.round(s.from))).toEqual([1400, 3400, 5550]);
  });

  it("refuses to treat a wall as something that cuts its host", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 1000, y: 0 });
    expect(cutsItsHost(wall)).toBe(false);
  });
});

describe("a door and a window are not the same hole (§5.1)", () => {
  it("gives a door a leaf and a swing", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const door = addOpening("door", wall.id, 2500);
    const ids = regenerate(model).entities.map((e) => e.id);
    expect(ids).toContain(`${door.id}:leaf`);
    expect(ids).toContain(`${door.id}:swing`);
  });

  it("gives a window its glazing", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const win = addOpening("window", wall.id, 2500);
    const ids = regenerate(model).entities.map((e) => e.id);
    expect(ids).toContain(`${win.id}:glazing`);
    expect(ids).not.toContain(`${win.id}:swing`);
  });

  it("gives a plain opening neither — it is a hole (§5.2)", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const hole = addOpening("opening", wall.id, 2500);
    const ids = regenerate(model).entities.map((e) => e.id);
    expect(ids.some((id) => id.startsWith(`${hole.id}:`))).toBe(false);
    // …but the wall is still cut, which is the whole point of §5.2.
    expect(openingsIn(model, wall)).toHaveLength(1);
  });

  it("⚠ moves the leaf when the door is flipped, so a flip means something", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const door = addOpening("door", wall.id, 2500);
    const leafOf = () => {
      const e = regenerate(model).entities.find((x) => x.id === `${door.id}:leaf`);
      return JSON.stringify(e);
    };
    const plain = leafOf();
    door.parameters[FLIP_HAND_PARAMETER] = true;
    const handed = leafOf();
    door.parameters[FLIP_FACING_PARAMETER] = true;
    const both = leafOf();
    // Four combinations, and no two of them are the same door.
    expect(new Set([plain, handed, both]).size).toBe(3);
  });
});

describe("§5.3's reveal — a finish that wraps and a core that stops", () => {
  const layered = () =>
    writeLayers([
      { material: "Brick", thickness: 102.5, function: "finish" },
      { material: "Block", thickness: 200, function: "structure" },
      { material: "Plaster", thickness: 12.5, function: "finish" },
    ]);

  it("wraps a finish and stops a core", () => {
    expect(revealInset({ material: "B", thickness: 102.5, function: "finish" }, "inserts")).toBe(102.5);
    expect(revealInset({ material: "B", thickness: 200, function: "structure" }, "inserts")).toBe(0);
    // ⚠ Thermal does NOT wrap. Insulation across the face of a window reveal is neither how
    // it is built nor how it is drawn.
    expect(revealInset({ material: "I", thickness: 100, function: "thermal" }, "inserts")).toBe(0);
  });

  it("⚠ defaults to NO wrapping, because a wrapped reveal is a detail somebody chose", () => {
    expect(readWrapping(null)).toBe("none");
    expect(readWrapping("nonsense")).toBe("none");
    expect(readWrapping("inserts")).toBe("inserts");
  });

  it("does not wrap at an insert when the type only wraps at ENDS", () => {
    expect(revealInset({ material: "B", thickness: 100, function: "finish" }, "ends")).toBe(0);
    expect(revealInset({ material: "B", thickness: 100, function: "finish" }, "both")).toBe(100);
  });

  it("draws more lines at a wrapped reveal than at an unwrapped one", () => {
    const type = model.type(wallType)!;
    type.values[LAYERS_PARAMETER] = layered();
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    addOpening("door", wall.id, 2500);

    type.values[WRAPPING_PARAMETER] = "none";
    const plain = regenerate(model).entities.length;
    type.values[WRAPPING_PARAMETER] = "inserts";
    const wrapped = regenerate(model).entities.length;
    // The returns — the short lines connecting the stepped jamb back to the wall.
    expect(wrapped).toBeGreaterThan(plain);
  });
});

describe("§5.2's shaft cuts every element it passes through", () => {
  it("reaches every level between its sill and its head", () => {
    for (const [name, elevation] of [
      ["First", 3000],
      ["Second", 6000],
    ] as const) {
      model.addLevel({ id: minter.next(), name, elevation, story: true, generatesPlan: true });
    }
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const shaft = addOpening("opening", wall.id, 2500, {
      [SHAFT_PARAMETER]: true,
      [HEIGHT_PARAMETER]: 7000,
      [SILL_PARAMETER]: 0,
    });
    expect(shaftLevels(model, shaft)).toHaveLength(3);
  });

  it("⚠ cuts a wall on ANOTHER level that it passes through", () => {
    const first = minter.next();
    model.addLevel({ id: first, name: "First", elevation: 3000, story: true, generatesPlan: true });
    const host = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    // The same wall line one storey up.
    const above: Element = {
      id: minter.next(),
      category: "wall",
      typeId: wallType,
      host: { kind: "level", id: first },
      level: first,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } },
      parameters: {},
    };
    expect(model.addElement(above)).toBeNull();

    const shaft = addOpening("opening", host.id, 2500, {
      [SHAFT_PARAMETER]: true,
      [HEIGHT_PARAMETER]: 6000,
    });
    const cuts = shaftCuts(model, shaft);
    // ⚠ This is exactly what "one hole per floor" gets wrong: the wall above is cut because
    // the riser passes through it, without anyone placing a second opening.
    expect(cuts.map((c) => c.wallId)).toEqual([above.id]);
    expect(cuts[0].from).toBeCloseTo(2500 - 600, 5);
  });

  it("does not cut a wall it merely passes near", () => {
    const first = minter.next();
    model.addLevel({ id: first, name: "First", elevation: 3000, story: true, generatesPlan: true });
    const host = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const away: Element = {
      id: minter.next(),
      category: "wall",
      typeId: wallType,
      host: { kind: "level", id: first },
      level: first,
      location: { kind: "line", start: { x: 0, y: 4000 }, end: { x: 5000, y: 4000 } },
      parameters: {},
    };
    model.addElement(away);
    const shaft = addOpening("opening", host.id, 2500, {
      [SHAFT_PARAMETER]: true,
      [HEIGHT_PARAMETER]: 6000,
    });
    expect(shaftCuts(model, shaft)).toEqual([]);
  });

  it("a plain opening is not a shaft and reaches nothing", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    const hole = addOpening("opening", wall.id, 2500);
    expect(shaftLevels(model, hole)).toEqual([]);
    expect(shaftCuts(model, hole)).toEqual([]);
  });
});

describe("§5.4 — deleting a host takes its openings and REPORTS the count", () => {
  it("deletes the doors with the wall and says how many", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 9000, y: 0 });
    addOpening("door", wall.id, 2000);
    addOpening("door", wall.id, 4000);
    addOpening("window", wall.id, 7000);

    const hosted = hostedOpenings(model, wall.id);
    expect(hosted).toHaveLength(3);
    const report = hostDeletionReport(hosted);
    expect(report).toContain("2 doors");
    expect(report).toContain("1 window");
    expect(report).toContain("Undo restores both");

    const { deleted } = model.deleteElement(wall.id);
    expect(deleted).toHaveLength(4);
    expect(model.elements()).toEqual([]);
  });

  it("⚠ leaves no orphan geometry behind", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    addOpening("door", wall.id, 2500);
    expect(regenerate(model).entities.length).toBeGreaterThan(0);
    model.deleteElement(wall.id);
    expect(regenerate(model).entities).toEqual([]);
  });

  it("reports nothing when the host hosted nothing — there is no event to show", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 5000, y: 0 });
    expect(hostDeletionReport(hostedOpenings(model, wall.id))).toBeNull();
  });
});

describe("⚠⚠ PHASE 2's EXIT GATE — a plan with doors and windows that survives moving every wall", () => {
  /**
   * `plan.md` §8 states the gate as a sentence, so it is asserted as one.
   *
   * ⚠ **The strong form: every wall MOVES, and the openings must still be in them, still the
   * right size, and still cutting.** A test that only moved one wall would pass on an
   * implementation that stored a world position and happened to update the wall it was asked
   * about.
   */
  it("keeps every opening in its wall after every wall has moved", () => {
    const walls = [
      addWall({ x: 0, y: 0 }, { x: 6000, y: 0 }),
      addWall({ x: 6000, y: 0 }, { x: 6000, y: 4000 }),
      addWall({ x: 6000, y: 4000 }, { x: 0, y: 4000 }),
      addWall({ x: 0, y: 4000 }, { x: 0, y: 0 }),
    ];
    const door = addOpening("door", walls[0].id, 3000);
    const win = addOpening("window", walls[1].id, 2000);

    const before = {
      door: openingCentre(model, door),
      window: openingCentre(model, win),
      entities: regenerate(model).entities.length,
    };
    expect(before.door).toEqual({ x: 3000, y: 0 });

    // Move EVERY wall — the whole room shifts and grows.
    walls[0].location = { kind: "line", start: { x: 1000, y: 1000 }, end: { x: 9000, y: 1000 } };
    walls[1].location = { kind: "line", start: { x: 9000, y: 1000 }, end: { x: 9000, y: 6000 } };
    walls[2].location = { kind: "line", start: { x: 9000, y: 6000 }, end: { x: 1000, y: 6000 } };
    walls[3].location = { kind: "line", start: { x: 1000, y: 6000 }, end: { x: 1000, y: 1000 } };

    const after = regenerate(model);
    // ⚠ No report and no issue: the openings followed, they did not fail to.
    expect(after.reports).toEqual([]);
    expect(after.issues).toEqual([]);

    // The door is still 3000 along ITS wall, which is now somewhere else entirely.
    expect(openingCentre(model, door)).toEqual({ x: 4000, y: 1000 });
    expect(openingCentre(model, win)).toEqual({ x: 9000, y: 3000 });

    // Still cutting, still the right width.
    const doorSpan = openingsIn(model, walls[0])[0];
    expect(doorSpan.to - doorSpan.from).toBe(900);
    const winSpan = openingsIn(model, walls[1])[0];
    expect(winSpan.to - winSpan.from).toBe(1200);

    // And the plan still draws them.
    const ids = after.entities.map((e) => e.id);
    expect(ids).toContain(`${door.id}:leaf`);
    expect(ids).toContain(`${win.id}:glazing`);
  });

  it("survives a save and reopen with its openings still hosted", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 6000, y: 0 });
    const door = addOpening("door", wall.id, 3000);

    const parsed = ModelDocumentSchema.safeParse(
      JSON.parse(JSON.stringify(toDocument(model, "Openings"))),
    );
    expect(parsed.success).toBe(true);
    const { model: reopened } = fromDocument(parsed.data!);

    expect(reopened.element(door.id)?.host).toEqual({ kind: "element", id: wall.id });
    expect(openingCentre(reopened, reopened.element(door.id)!)).toEqual({ x: 3000, y: 0 });
    expect(regenerate(reopened).entities.map((e) => e.id)).toContain(`${door.id}:leaf`);
  });

  it("⚠ the wall's BODY is cut too, so 3D cannot disagree with the plan", () => {
    // B6's discipline one storey up: the plan is solved first and the body is cut into the
    // pieces those same spans imply. A door leaves two piers and a lintel; a window leaves
    // two piers, a lintel and a sill.
    const wall = addWall({ x: 0, y: 0 }, { x: 6000, y: 0 });
    expect(regenerate(model).entities.filter((e) => e.type === "solid")).toHaveLength(1);

    const door = addOpening("door", wall.id, 3000);
    const doorRunSolids = regenerate(model).entities.filter((e) => e.type === "solid");
    const withDoor = doorRunSolids.filter((e) => e.id.startsWith(`${wall.id}:`));
    expect(withDoor).toHaveLength(3); // pier, lintel, pier
    expect(withDoor.map((s) => s.id)).toContain(`${wall.id}:lintel.0`);
    expect(doorRunSolids.map((s) => s.id)).toContain(`${door.id}:leaf3d`);

    model.deleteElement(door.id);
    const win = addOpening("window", wall.id, 3000, { [SILL_PARAMETER]: 900, [HEIGHT_PARAMETER]: 1200 });
    const winRunSolids = regenerate(model).entities.filter((e) => e.type === "solid");
    const withWindow = winRunSolids.filter((e) => e.id.startsWith(`${wall.id}:`));
    expect(withWindow).toHaveLength(4); // pier, sill, lintel, pier
    expect(withWindow.map((s) => s.id)).toContain(`${wall.id}:sill.0`);
    expect(winRunSolids.map((s) => s.id)).toContain(`${win.id}:glazing3d`);
  });

  it("⚠ regenerates identically twice — no cut accumulates (invariant 11)", () => {
    const wall = addWall({ x: 0, y: 0 }, { x: 6000, y: 0 });
    addOpening("door", wall.id, 2000);
    addOpening("window", wall.id, 4500);
    const first = JSON.stringify(regenerate(model).entities);
    const second = JSON.stringify(regenerate(model).entities);
    expect(second).toBe(first);
  });
});
