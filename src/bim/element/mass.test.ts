/**
 * Massing (spec.md §3.6, plan.md B16).
 *
 * **NEW in Build.**
 */

import { beforeEach, describe, expect, it } from "vitest";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { regenerate } from "./solve";
import { schedulesAsBuildingElement } from "./category";
import {
  MASS_HEIGHT_PARAMETER,
  MASS_TARGET_AREA_PARAMETER,
  convertFaceToWall,
  detachFromMass,
  followedLocation,
  massFaces,
  massFloorAreas,
  massFootprint,
  massOwnsGeometry,
  massQuantities,
  polygonArea,
  resolveMassAssociations,
} from "./mass";
import { dragWallEnd, grabAt, pushMassFace, pushWallFace } from "./gesture";
import { ModelDocumentSchema, fromDocument, toDocument, totalDrops } from "../io/ambd";
import type { Element } from "./element";

let model: ElementModel;
let minter: IdMinter;
let ground: string;
let massType: string;
let wallType: string;

/** A 6000 × 4000 rectangle on the ground floor, 3000 tall. */
function makeMass(overrides: Partial<Element> = {}): Element {
  const element: Element = {
    id: minter.next(),
    category: "mass",
    typeId: massType,
    host: { kind: "level", id: ground },
    level: ground,
    location: {
      kind: "boundary",
      points: [
        { x: 0, y: 0 },
        { x: 6000, y: 0 },
        { x: 6000, y: 4000 },
        { x: 0, y: 4000 },
      ],
    },
    parameters: { [MASS_HEIGHT_PARAMETER]: 3000 },
    ...overrides,
  };
  expect(model.addElement(element)).toBeNull();
  return element;
}

beforeEach(() => {
  minter = new IdMinter("mas");
  model = new ElementModel(minter);
  ground = minter.next();
  model.addLevel({ id: ground, name: "Ground", elevation: 0, story: true, generatesPlan: true });
  massType = minter.next();
  model.addType({ id: massType, category: "mass", name: "Mass", parameters: [], values: {} });
  wallType = minter.next();
  model.addType({
    id: wallType,
    category: "wall",
    name: "Generic 200",
    parameters: [{ name: "thickness", kind: "length", binding: "type" }],
    values: { thickness: 200 },
  });
});

describe("a mass is authored geometry, and it never claims to be a building", () => {
  it("takes its shape from a drawn footprint and a typed height", () => {
    const mass = makeMass();
    expect(massFootprint(mass)).toHaveLength(4);
    expect(massFaces(mass)).toHaveLength(4);
    expect(polygonArea(massFootprint(mass)!)).toBe(24_000_000);
  });

  it("measures the same area whichever way the footprint was drawn", () => {
    // ⚠ Winding is a drafting accident nobody decides. A gross floor area that changed
    // sign with the direction somebody happened to pick would be a confident wrong number.
    const clockwise = [
      { x: 0, y: 0 },
      { x: 0, y: 4000 },
      { x: 6000, y: 4000 },
      { x: 6000, y: 0 },
    ];
    expect(polygonArea(clockwise)).toBe(24_000_000);
  });

  it("⚠ draws NOTHING and says so when it has no height", () => {
    // A wall with no height measures level-to-level (§4.1) because a wall is derived. A
    // mass is authored (B16), so nothing in the model implies how tall it should be —
    // defaulting would author a building on the user's behalf.
    const mass = makeMass({ parameters: {} });
    const result = regenerate(model);
    expect(result.entities).toHaveLength(0);
    expect(result.reports[0]?.elementId).toBe(mass.id);
    expect(result.reports[0]?.reason).toContain("no height");
  });

  it("⚠ never counts as a building element in a schedule (§3.6)", () => {
    // So that "count the doors" can never return a mass, and a takeoff cannot price a
    // shape nobody has decided is anything yet.
    expect(schedulesAsBuildingElement("mass")).toBe(false);
    expect(schedulesAsBuildingElement("wall")).toBe(true);
  });

  it("schedules as gross volume and surface area, and nothing else", () => {
    const mass = makeMass();
    const q = massQuantities(mass)!;
    expect(q.volume).toBe(24_000_000 * 3000);
    expect(q.footprintArea).toBe(24_000_000);
    // Both caps plus the sides — a mass is a closed prism, so the underside counts.
    expect(q.surfaceArea).toBe(24_000_000 * 2 + 20_000 * 3000);
  });

  it("emits a footprint and a solid you can orbit", () => {
    makeMass();
    const { entities } = regenerate(model);
    expect(entities.filter((e) => e.type === "solid")).toHaveLength(1);
    // Four edges of the closed footprint.
    expect(entities.filter((e) => e.type === "line")).toHaveLength(4);
  });

  it("refuses a boundary that encloses no area", () => {
    const mass = makeMass({
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 1000, y: 0 },
        ],
      },
    });
    expect(massFootprint(mass)).toBeNull();
    expect(regenerate(model).reports[0]?.reason).toContain("at least three points");
  });
});

describe("mass floors — the part that earns its keep (§3.6)", () => {
  it("gives gross floor area per level, and a total", () => {
    for (const [name, elevation] of [
      ["First", 3000],
      ["Second", 6000],
    ] as const) {
      model.addLevel({
        id: minter.next(),
        name,
        elevation,
        story: true,
        generatesPlan: true,
      });
    }
    // 9000 tall from the ground: spans Ground, First and Second.
    const mass = makeMass({ parameters: { [MASS_HEIGHT_PARAMETER]: 9000 } });
    const report = massFloorAreas(model, mass);
    expect(report.floors.map((f) => f.levelName)).toEqual(["Ground", "First", "Second"]);
    expect(report.total).toBe(24_000_000 * 3);
  });

  it("⚠ does not count a level exactly at the top of the mass", () => {
    // Half-open [base, top): a level at the top of a mass is the level ABOVE it, and
    // counting it would add a storey of floor area to every mass in the project.
    const first = minter.next();
    model.addLevel({ id: first, name: "First", elevation: 3000, story: true, generatesPlan: true });
    const mass = makeMass({ parameters: { [MASS_HEIGHT_PARAMETER]: 3000 } });
    expect(massFloorAreas(model, mass).floors.map((f) => f.levelName)).toEqual(["Ground"]);
  });

  it("compares against a target when one is set, and reports no target when none is", () => {
    const withTarget = makeMass({
      parameters: { [MASS_HEIGHT_PARAMETER]: 3000, [MASS_TARGET_AREA_PARAMETER]: 20_000_000 },
    });
    const report = massFloorAreas(model, withTarget);
    expect(report.target).toBe(20_000_000);
    expect(report.difference).toBe(4_000_000);

    // ⚠ No target means null, not zero. A feasibility study with no brief yet is a real
    // state, and "24,000,000 over" against a target nobody set is a confident wrong number.
    const withoutTarget = makeMass();
    expect(massFloorAreas(model, withoutTarget).target).toBeNull();
    expect(massFloorAreas(model, withoutTarget).difference).toBeNull();
  });

  it("⚠ pins the extrusion assumption, so a tapered mass fails loudly", () => {
    // Every spanned level gets the FOOTPRINT's area, which is exact for a prism and wrong
    // for a taper. §3.6's mass is an extrusion today. The day one can taper, this is the
    // test that has to change — a test asserting only "the total is positive" would let a
    // silently wrong feasibility study ship.
    const first = minter.next();
    model.addLevel({ id: first, name: "First", elevation: 3000, story: true, generatesPlan: true });
    const mass = makeMass({ parameters: { [MASS_HEIGHT_PARAMETER]: 6000 } });
    const areas = massFloorAreas(model, mass).floors.map((f) => f.area);
    expect(new Set(areas).size).toBe(1);
  });

  it("refuses rather than reporting zero when there is no height", () => {
    const mass = makeMass({ parameters: {} });
    const report = massFloorAreas(model, mass);
    expect(report.refusal).toContain("no height");
    expect(report.floors).toEqual([]);
  });
});

describe("face-to-element conversion — where a mass becomes a building (§3.6)", () => {
  it("makes an ORDINARY wall from a face, associated to it", () => {
    const mass = makeMass();
    const made = convertFaceToWall(model, mass.id, 0, wallType);
    expect("element" in made).toBe(true);
    const wall = (made as { element: Element }).element;

    // Ordinary: its category, type and level are a wall's, and nothing marks it special.
    expect(wall.category).toBe("wall");
    expect(wall.level).toBe(ground);
    expect(wall.host).toEqual({ kind: "level", id: ground });
    expect(wall.location).toEqual({
      kind: "line",
      start: { x: 0, y: 0 },
      end: { x: 6000, y: 0 },
    });
    // The two marks it does carry, and they are different facts.
    expect(wall.derivedFrom).toBe(mass.id);
    expect(wall.massAssociation).toEqual({ massId: mass.id, faceIndex: 0, faceCount: 4 });
  });

  it("⚠ hosts the wall on the LEVEL, not on the mass", () => {
    // Hosting on the mass would make §5.4 delete the wall when the mass goes — and §3.6
    // says a broken association KEEPS the element rather than losing it.
    const mass = makeMass();
    const made = convertFaceToWall(model, mass.id, 1, wallType);
    const wall = (made as { element: Element }).element;
    model.deleteElement(mass.id);
    expect(model.element(wall.id)).toBeDefined();
  });

  it("refuses a face that does not exist, and says how many there are", () => {
    const mass = makeMass();
    const made = convertFaceToWall(model, mass.id, 9, wallType);
    expect((made as { refused: string }).refused).toContain("4 faces");
  });

  it("refuses a non-wall type by name (Phase 4's conversions are not built)", () => {
    const floorType = minter.next();
    model.addType({ id: floorType, category: "floor", name: "Slab", parameters: [], values: {} });
    const mass = makeMass();
    const made = convertFaceToWall(model, mass.id, 0, floorType);
    expect((made as { refused: string }).refused).toContain("Only walls");
  });

  it("refuses to convert a face of something that is not a mass", () => {
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 0, wallType) as { element: Element }).element;
    const made = convertFaceToWall(model, wall.id, 0, wallType);
    expect((made as { refused: string }).refused).toContain("not a mass");
  });
});

describe("the association is the point — the wall follows the mass", () => {
  it("moves the wall when the mass's footprint moves", () => {
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 0, wallType) as { element: Element }).element;

    mass.location = {
      kind: "boundary",
      points: [
        { x: 0, y: 1000 },
        { x: 6000, y: 1000 },
        { x: 6000, y: 5000 },
        { x: 0, y: 5000 },
      ],
    };
    const issues = resolveMassAssociations(model);
    expect(issues).toEqual([]);
    expect(model.element(wall.id)?.location).toEqual({
      kind: "line",
      start: { x: 0, y: 1000 },
      end: { x: 6000, y: 1000 },
    });
  });

  it("⚠ resolves BEFORE the joins, so a corner is solved where the wall now is", () => {
    // Run the other way round, a wall would join at the position it held before the mass
    // moved — §4.3's "looks right in 3D and is wrong in every plan" by another route.
    const mass = makeMass();
    const a = (convertFaceToWall(model, mass.id, 0, wallType) as { element: Element }).element;
    convertFaceToWall(model, mass.id, 1, wallType);
    mass.location = {
      kind: "boundary",
      points: [
        { x: 0, y: 0 },
        { x: 9000, y: 0 },
        { x: 9000, y: 4000 },
        { x: 0, y: 4000 },
      ],
    };
    const { entities } = regenerate(model);
    // The regeneration itself moved the wall, and the emitted geometry reaches the new corner.
    expect(model.element(a.id)?.location).toMatchObject({ end: { x: 9000, y: 0 } });
    const xs = entities
      .filter((e) => e.type === "line" && e.id.startsWith(`${a.id}:`))
      .flatMap((e) => [(e as { a: { x: number } }).a.x, (e as { b: { x: number } }).b.x]);
    expect(Math.max(...xs)).toBeGreaterThan(8000);
  });

  it("⚠ is idempotent, which is what keeps invariant 11 true", () => {
    const mass = makeMass();
    convertFaceToWall(model, mass.id, 2, wallType);
    const first = regenerate(model);
    const second = regenerate(model);
    expect(JSON.stringify(second.entities)).toBe(JSON.stringify(first.entities));
    expect(second.issues).toEqual(first.issues);
  });
});

describe("⚠ a change the element cannot follow is REPORTED and the geometry is KEPT", () => {
  it("keeps its last good geometry when the mass gains a face", () => {
    // §3.6: "silently deleting the wall loses work, and silently producing something
    // arbitrary produces a building nobody authored." Both halves are asserted here.
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 2, wallType) as { element: Element }).element;
    const before = JSON.parse(JSON.stringify(model.element(wall.id)!.location));

    // A fifth point renumbers every face after it — face 2 is no longer the face picked.
    mass.location = {
      kind: "boundary",
      points: [
        { x: 0, y: 0 },
        { x: 3000, y: -500 },
        { x: 6000, y: 0 },
        { x: 6000, y: 4000 },
        { x: 0, y: 4000 },
      ],
    };
    const issues = resolveMassAssociations(model);
    expect(issues).toHaveLength(1);
    expect(issues[0].kind).toBe("massAssociationBroken");
    expect(issues[0].subject).toBe(wall.id);
    expect(issues[0].message).toContain("not the same face");
    // ⚠ Kept, not deleted and not moved.
    expect(model.element(wall.id)!.location).toEqual(before);
  });

  it("keeps its geometry when the mass is deleted outright", () => {
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 0, wallType) as { element: Element }).element;
    model.deleteElement(mass.id);

    const issues = resolveMassAssociations(model);
    expect(issues[0]?.kind).toBe("massAssociationBroken");
    expect(model.element(wall.id)?.location).toEqual({
      kind: "line",
      start: { x: 0, y: 0 },
      end: { x: 6000, y: 0 },
    });
  });

  it("⚠ follows a footprint whose points MOVED, which is a mass being designed", () => {
    // The distinction the whole `faceCount` field exists for: moving points is design and
    // must follow; adding or removing points renumbers faces and must not.
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 1, wallType) as { element: Element }).element;
    mass.location = {
      kind: "boundary",
      points: [
        { x: 0, y: 0 },
        { x: 8000, y: 0 },
        { x: 8000, y: 4000 },
        { x: 0, y: 4000 },
      ],
    };
    expect(resolveMassAssociations(model)).toEqual([]);
    expect(model.element(wall.id)?.location).toEqual({
      kind: "line",
      start: { x: 8000, y: 0 },
      end: { x: 8000, y: 4000 },
    });
  });

  it("reports the break through the model's issue surface, not as a one-time message", () => {
    const mass = makeMass();
    convertFaceToWall(model, mass.id, 0, wallType);
    model.deleteElement(mass.id);
    const { issues, reports } = regenerate(model);
    // An issue, because it stays true until someone fixes it — not a report, which is
    // something that happened once (§0.6, and `RegenResult`'s two channels).
    expect(issues.some((i) => i.kind === "massAssociationBroken")).toBe(true);
    expect(reports).toEqual([]);
  });
});

describe("detaching the association keeps the wall (§3.6's third DETACH)", () => {
  it("leaves an ordinary wall that no longer follows", () => {
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 0, wallType) as { element: Element }).element;
    expect(detachFromMass(model.element(wall.id)!)).toBe(true);

    mass.location = {
      kind: "boundary",
      points: [
        { x: 0, y: 9000 },
        { x: 6000, y: 9000 },
        { x: 6000, y: 13000 },
        { x: 0, y: 13000 },
      ],
    };
    expect(resolveMassAssociations(model)).toEqual([]);
    // Unmoved, and still a wall.
    expect(model.element(wall.id)?.location).toEqual({
      kind: "line",
      start: { x: 0, y: 0 },
      end: { x: 6000, y: 0 },
    });
    expect(model.element(wall.id)?.category).toBe("wall");
  });

  it("⚠ keeps `derivedFrom` while clearing the association — they are different facts", () => {
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 0, wallType) as { element: Element }).element;
    detachFromMass(model.element(wall.id)!);
    // Where it CAME from is history and never becomes untrue; what it FOLLOWS is live.
    expect(model.element(wall.id)?.derivedFrom).toBe(mass.id);
    expect(model.element(wall.id)?.massAssociation).toBeUndefined();
  });

  it("says nothing happened when there was no association to break", () => {
    const mass = makeMass();
    expect(detachFromMass(mass)).toBe(false);
  });
});

describe("⚠ the association survives a save and reopen", () => {
  it("keeps following the mass after a round trip", () => {
    // ⚠ Written because the sibling defect fixed in this same session was exactly this
    // shape: `Element.location` was modelled and not persisted, so every saved building
    // came back empty. A model that reopened with its walls no longer following the mass
    // they were made from would have quietly turned a design method back into a sketch —
    // and it would look fine until somebody moved the mass.
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 1, wallType) as { element: Element }).element;

    const parsed = ModelDocumentSchema.safeParse(
      JSON.parse(JSON.stringify(toDocument(model, "Massing"))),
    );
    expect(parsed.success).toBe(true);
    const { model: reopened, drops } = fromDocument(parsed.data!);
    expect(totalDrops(drops)).toBe(0);

    expect(reopened.element(wall.id)?.massAssociation).toEqual({
      massId: mass.id,
      faceIndex: 1,
      faceCount: 4,
    });

    // And it still FOLLOWS, which is the fact the field exists to carry.
    const reopenedMass = reopened.element(mass.id)!;
    reopenedMass.location = {
      kind: "boundary",
      points: [
        { x: 0, y: 0 },
        { x: 7500, y: 0 },
        { x: 7500, y: 4000 },
        { x: 0, y: 4000 },
      ],
    };
    expect(resolveMassAssociations(reopened)).toEqual([]);
    expect(reopened.element(wall.id)?.location).toMatchObject({ start: { x: 7500, y: 0 } });
  });

  it("keeps a DETACHED element detached after a round trip", () => {
    // The other half: detaching must not be undone by reopening the file.
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 0, wallType) as { element: Element }).element;
    detachFromMass(model.element(wall.id)!);

    const parsed = ModelDocumentSchema.safeParse(
      JSON.parse(JSON.stringify(toDocument(model, "Detached"))),
    );
    const { model: reopened } = fromDocument(parsed.data!);
    expect(reopened.element(wall.id)?.massAssociation).toBeUndefined();
    expect(reopened.element(wall.id)?.derivedFrom).toBe(mass.id);
  });
});

describe("a wall that follows a mass refuses the gesture that would be undone", () => {
  it("⚠ refuses a drag of its END, naming the mass and the way out", () => {
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 0, wallType) as { element: Element }).element;
    const result = dragWallEnd(
      model,
      { kind: "end", elementId: wall.id, at: "end" },
      { x: 9000, y: 0 },
    );
    expect(result).toHaveProperty("refused");
    expect((result as { refused: string }).refused).toContain("follows face 1");
    expect((result as { refused: string }).refused).toContain("detach");
    // ⚠ And it did NOT move — a refusal that mutated first would be the silent edit.
    expect(model.element(wall.id)?.location).toMatchObject({ end: { x: 6000, y: 0 } });
  });

  it("⚠ still allows its FACE to be pushed, because thickness is the TYPE's", () => {
    // The precision that matters: a mass face supplies the wall's location line and nothing
    // else. Refusing both would make a mass-derived wall un-thickenable for no reason
    // anyone could state.
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 0, wallType) as { element: Element }).element;
    const pushed = pushWallFace(
      model,
      { kind: "face", elementId: wall.id, side: 1 },
      { x: 3000, y: 160 },
      { preview: true },
    );
    expect(pushed).toHaveProperty("feedback");
    expect((pushed as { thickness: number }).thickness).toBe(320);
  });

  it("allows the drag again once the association is detached", () => {
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 0, wallType) as { element: Element }).element;
    detachFromMass(model.element(wall.id)!);
    const result = dragWallEnd(
      model,
      { kind: "end", elementId: wall.id, at: "end" },
      { x: 9000, y: 0 },
    );
    expect(result).toHaveProperty("feedback");
    expect(model.element(wall.id)?.location).toMatchObject({ end: { x: 9000, y: 0 } });
  });
});

describe("§3.6's 'push and pull it' — a mass face moves", () => {
  it("moves the whole face perpendicular to itself, keeping the shape closed", () => {
    const mass = makeMass();
    // Face 1 runs from (6000,0) to (6000,4000); push it out to x = 9000.
    const result = pushMassFace(
      model,
      { kind: "massFace", elementId: mass.id, faceIndex: 1 },
      { x: 9000, y: 2000 },
    );
    expect(result).toHaveProperty("points");
    const points = (result as { points: { x: number; y: number }[] }).points;
    expect(points).toHaveLength(4);
    expect(points[1]).toEqual({ x: 9000, y: 0 });
    expect(points[2]).toEqual({ x: 9000, y: 4000 });
    // The untouched corners stay exactly where they were.
    expect(points[0]).toEqual({ x: 0, y: 0 });
    expect(points[3]).toEqual({ x: 0, y: 4000 });
  });

  it("⚠ keeps the FACE COUNT, so everything following the mass keeps following it", () => {
    // Pushing a mass out is the ordinary design move. If it renumbered faces, it would break
    // every wall made from the mass — which is what INSERTING a point does, correctly, for a
    // different gesture.
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 0, wallType) as { element: Element }).element;
    pushMassFace(model, { kind: "massFace", elementId: mass.id, faceIndex: 1 }, { x: 9000, y: 2000 });

    expect(resolveMassAssociations(model)).toEqual([]);
    // Face 0 is still (0,0)→(9000,0), and the wall followed it out.
    expect(model.element(wall.id)?.location).toEqual({
      kind: "line",
      start: { x: 0, y: 0 },
      end: { x: 9000, y: 0 },
    });
  });

  it("reports the new gross area, which is the number being watched", () => {
    const mass = makeMass();
    const result = pushMassFace(
      model,
      { kind: "massFace", elementId: mass.id, faceIndex: 1 },
      { x: 9000, y: 2000 },
      { preview: true },
    );
    expect((result as { feedback: { label: string } }).feedback.label).toContain("36 m²");
    // ⚠ Preview writes nothing.
    expect(massFootprint(model.element(mass.id)!)![1]).toEqual({ x: 6000, y: 0 });
  });

  it("⚠ never carries a type warning, because a mass's geometry is instance-level", () => {
    const mass = makeMass();
    const result = pushMassFace(
      model,
      { kind: "massFace", elementId: mass.id, faceIndex: 0 },
      { x: 3000, y: -1000 },
      { preview: true },
    );
    expect((result as { feedback: { typeWarning: null } }).feedback.typeWarning).toBeNull();
  });

  it("refuses a push that would collapse the mass, rather than making a meaningless shape", () => {
    const mass = makeMass();
    // Push face 1 back past face 3 — the footprint would turn inside out.
    const result = pushMassFace(
      model,
      { kind: "massFace", elementId: mass.id, faceIndex: 1 },
      { x: 0, y: 2000 },
    );
    expect((result as { refused: string }).refused).toContain("collapse");
    // ⚠ And nothing was written — a refusal that mutated first is a silent edit.
    expect(massFootprint(model.element(mass.id)!)![1]).toEqual({ x: 6000, y: 0 });
  });

  it("is found by a drag on the face, after walls have had their chance", () => {
    const mass = makeMass();
    // ⚠ A mass is often drawn around the building it becomes, so its faces sit near the
    // walls made from them. The wall wins the tie; the mass is reachable where no wall is.
    const grab = grabAt(model, { x: 3000, y: 4000 }, 50);
    expect(grab).toEqual({ kind: "massFace", elementId: mass.id, faceIndex: 2 });
  });
});

describe("an associated element's geometry is owned by its mass", () => {
  it("names the association, so a direct gesture can refuse with the reason", () => {
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 0, wallType) as { element: Element }).element;
    expect(massOwnsGeometry(model.element(wall.id)!)?.massId).toBe(mass.id);
    expect(massOwnsGeometry(mass)).toBeNull();
  });

  it("reports a followed location for an associated element and refuses for a free one", () => {
    const mass = makeMass();
    const wall = (convertFaceToWall(model, mass.id, 3, wallType) as { element: Element }).element;
    expect(followedLocation(model, model.element(wall.id)!)).toHaveProperty("location");
    expect(followedLocation(model, mass)).toHaveProperty("broken");
  });
});
