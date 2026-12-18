/**
 * Floors and the enclosing-walls walk (spec.md §6.1) — **Phase 4, slice 1.**
 *
 * ⚠ **The enclosure walk gets the most tests here, and deliberately.** It is a planar-face
 * traversal whose correctness depends on a winding convention I reasoned about — which is the
 * exact shape of the mistake slice 5 caught in the revision cloud's bulge sign. So it is tested
 * against *areas and containment*, which are facts, rather than against the order it happens to
 * return points in.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { regenerate } from "./solve";
import { enclosingLoop, pointInPolygon } from "./enclosure";
import {
  boundaryRefusal,
  floorArea,
  floorThickness,
  FLOOR_ALIGNMENT_PARAMETER,
  normalisedBoundary,
  signedArea,
} from "./floor";
import { LAYERS_PARAMETER, writeLayers } from "./wallType";
import type { Element } from "./element";
import type { Point } from "../../engine/viewport/camera";

let currentModel: ElementModel;
const activeModel = () => currentModel;
const setModel = (m: ElementModel) => {
  currentModel = m;
};
function createFloor(points: Point[], levelId?: string): { element: Element } | { refused: string } {
  const m = currentModel;
  const level = (levelId ? m.level(levelId) : undefined) ?? m.activeLevel() ?? m.levels()[0];
  if (!level) return { refused: "no level" };
  let floorType = m.types().find((t) => t.category === "floor");
  if (!floorType) {
    const typeId = m.mint();
    floorType = { id: typeId, category: "floor", name: "Floor", parameters: [], values: { thickness: 200 } };
    m.addType(floorType);
  }
  const el: Element = {
    id: m.mint(),
    category: "floor",
    typeId: floorType.id,
    host: { kind: "level", id: level.id },
    level: level.id,
    location: { kind: "boundary", points },
    parameters: {},
  };
  const refusal = m.addElement(el);
  return refusal ? { refused: refusal } : { element: el };
}

let model: ElementModel;
let minter: IdMinter;
let ground: string;
let wallType: string;

/** A wall from a to b, on the ground level. */
function wall(a: Point, b: Point): Element {
  const element: Element = {
    id: model.mint(),
    category: "wall",
    typeId: wallType,
    host: { kind: "level", id: ground },
    level: ground,
    location: { kind: "line", start: a, end: b },
    parameters: {},
  };
  model.addElement(element);
  return element;
}

/** Four walls enclosing (0,0)–(w,h). */
function room(w: number, h: number, ox = 0, oy = 0): void {
  const c: Point[] = [
    { x: ox, y: oy },
    { x: ox + w, y: oy },
    { x: ox + w, y: oy + h },
    { x: ox, y: oy + h },
  ];
  for (let i = 0; i < 4; i++) wall(c[i], c[(i + 1) % 4]);
}

beforeEach(() => {
  minter = new IdMinter("flr");
  model = new ElementModel(minter);
  setModel(model);
  ground = minter.next();
  model.addLevel({ id: ground, name: "Ground", elevation: 0, story: true, generatesPlan: true });
  wallType = minter.next();
  model.addType({
    id: wallType,
    category: "wall",
    name: "Generic 200",
    parameters: [{ name: LAYERS_PARAMETER, kind: "text", binding: "type" }],
    values: {},
  });
});

describe("§6.1 — a boundary, normalised", () => {
  it("drops a repeated closing point and duplicate vertices", () => {
    // A sketch tool produces both, and a zero-length edge makes the shoelace fine but the
    // extrusion degenerate.
    const b = normalisedBoundary([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 0 },
    ]);
    expect(b).toHaveLength(3);
  });

  it("⚠ turns a CLOCKWISE sketch counter-clockwise, so an extrusion is never inside-out", () => {
    const cw = [
      { x: 0, y: 0 },
      { x: 0, y: 100 },
      { x: 100, y: 100 },
      { x: 100, y: 0 },
    ];
    expect(signedArea(cw)).toBeLessThan(0);
    expect(signedArea(normalisedBoundary(cw))).toBeGreaterThan(0);
    // ⚠ Same shape either way round — the AREA is unchanged, only the winding.
    expect(floorArea(cw)).toBeCloseTo(10000, 6);
  });

  it("refuses a boundary that is not one, with a reason", () => {
    expect(boundaryRefusal([{ x: 0, y: 0 }, { x: 100, y: 0 }])).toContain("three");
    // Collinear: three distinct points enclosing nothing. ⚠ Refused rather than repaired — a
    // guess would produce a floor whose area is not the area anybody drew.
    expect(
      boundaryRefusal([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 200, y: 0 },
      ]),
    ).toContain("no area");
    expect(
      boundaryRefusal([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ]),
    ).toBeNull();
  });
});

describe("⚠ §6.1 — picked from bounding walls", () => {
  it("finds the loop around a point inside four walls", () => {
    room(4000, 3000);
    const loop = enclosingLoop(model, { x: 2000, y: 1500 });
    expect(loop).not.toBeNull();
    // ⚠ Asserted by AREA, not by point order — the order is an implementation detail of the
    // traversal, the area is the fact.
    expect(floorArea(loop!)).toBeCloseTo(4000 * 3000, 3);
    expect(pointInPolygon({ x: 2000, y: 1500 }, loop!)).toBe(true);
  });

  it("⚠ returns NULL when the point is outside the walls", () => {
    room(4000, 3000);
    expect(enclosingLoop(model, { x: 9000, y: 9000 })).toBeNull();
  });

  it("⚠ returns NULL when the walls do not close — §9.1's unenclosed room", () => {
    // Three sides of a rectangle. This is the case §9.1 requires be REPORTED rather than
    // guessed at, and the caller turns null into that report.
    wall({ x: 0, y: 0 }, { x: 4000, y: 0 });
    wall({ x: 4000, y: 0 }, { x: 4000, y: 3000 });
    wall({ x: 4000, y: 3000 }, { x: 0, y: 3000 });
    expect(enclosingLoop(model, { x: 2000, y: 1500 })).toBeNull();
  });

  it("⚠ picks the SMALLEST enclosing face, not the outer one", () => {
    // Two rooms sharing a wall. The outer boundary also contains the point — by walking the
    // whole thing the wrong way round — and picking it would make one floor swallow both rooms.
    room(4000, 3000);
    wall({ x: 4000, y: 0 }, { x: 7000, y: 0 });
    wall({ x: 7000, y: 0 }, { x: 7000, y: 3000 });
    wall({ x: 7000, y: 3000 }, { x: 4000, y: 3000 });

    const left = enclosingLoop(model, { x: 2000, y: 1500 });
    const right = enclosingLoop(model, { x: 5500, y: 1500 });
    expect(floorArea(left!)).toBeCloseTo(4000 * 3000, 3);
    expect(floorArea(right!)).toBeCloseTo(3000 * 3000, 3);
  });

  it("handles an L-shaped room — the case a bounding box gets wrong", () => {
    // ⚠ The shape that rules out every simpler approach. A bounding box would report
    // 6000 × 6000 = 36 m²; the room is 27 m².
    const pts: Point[] = [
      { x: 0, y: 0 },
      { x: 6000, y: 0 },
      { x: 6000, y: 3000 },
      { x: 3000, y: 3000 },
      { x: 3000, y: 6000 },
      { x: 0, y: 6000 },
    ];
    for (let i = 0; i < pts.length; i++) wall(pts[i], pts[(i + 1) % pts.length]);
    const loop = enclosingLoop(model, { x: 1000, y: 1000 });
    expect(loop).not.toBeNull();
    expect(floorArea(loop!) / 1e6).toBeCloseTo(27, 6);
  });

  it("⚠ tolerates corners that do not meet EXACTLY, as a join does", () => {
    // Walls drawn by hand rarely share a coordinate to the last decimal. Without the join
    // tolerance every corner is two nodes a fraction apart, no loop ever closes, and it looks
    // exactly like a room the user failed to draw properly.
    wall({ x: 0, y: 0 }, { x: 4000, y: 0 });
    wall({ x: 4000.0001, y: 0 }, { x: 4000, y: 3000 });
    wall({ x: 4000, y: 3000.0001 }, { x: 0, y: 3000 });
    wall({ x: 0, y: 3000 }, { x: 0, y: 0 });
    expect(enclosingLoop(model, { x: 2000, y: 1500 })).not.toBeNull();
  });
});

describe("§6.1 — a floor draws", () => {
  it("emits an outline and one solid PER LAYER", () => {
    const made = createFloor([
      { x: 0, y: 0 },
      { x: 4000, y: 0 },
      { x: 4000, y: 3000 },
      { x: 0, y: 3000 },
    ]);
    expect("refused" in made).toBe(false);
    if ("refused" in made) return;

    activeModel().type(made.element.typeId)!.values[LAYERS_PARAMETER] = writeLayers([
      { material: "Screed", thickness: 75, function: "finish" },
      { material: "Concrete", thickness: 200, function: "structure" },
    ]);

    const { entities } = regenerate(activeModel());
    const mine = entities.filter((e) => e.id.startsWith(made.element.id));
    // ⚠ One solid per LAYER, not one per floor. A single slab-shaped box draws the same thing
    // in plan and lies in section the moment §11.6's poché reads layer functions — and §6.1
    // asks for "the same consequences in section" as a wall's stack.
    expect(mine.filter((e) => e.type === "solid")).toHaveLength(2);
    expect(mine.filter((e) => e.type === "line")).toHaveLength(4);
  });

  it("⚠ hangs the layers BELOW the boundary — the level is the top of the floor", () => {
    // The decision `floor.ts` states: a level on a drawing is FINISHED FLOOR LEVEL, so a floor
    // on Ground at 0 has its finish at 0 and its structure below. The alternative puts every
    // room 150 mm shorter than the section says.
    const made = createFloor([
      { x: 0, y: 0 },
      { x: 4000, y: 0 },
      { x: 4000, y: 3000 },
    ]);
    if ("refused" in made) throw new Error(made.refused);
    activeModel().type(made.element.typeId)!.values[LAYERS_PARAMETER] = writeLayers([
      { material: "Screed", thickness: 75, function: "finish" },
      { material: "Concrete", thickness: 200, function: "structure" },
    ]);

    const solids = regenerate(activeModel())
      .entities.filter((e) => e.type === "solid" && e.id.startsWith(made.element.id))
      .map((e) => (e as { elevation?: number }).elevation ?? 0)
      .sort((a, b) => b - a);
    // Top layer's underside at -75, structure's at -275. Nothing at or above 0.
    expect(solids).toEqual([-75, -275]);
  });

  it("⚠ sits on its LEVEL, not at zero", () => {
    const first = minter.next();
    activeModel().addLevel({
      id: first,
      name: "First",
      elevation: 3000,
      story: true,
      generatesPlan: true,
    });
    const made = createFloor(
      [
        { x: 0, y: 0 },
        { x: 4000, y: 0 },
        { x: 4000, y: 3000 },
      ],
      first,
    );
    if ("refused" in made) throw new Error(made.refused);
    const solid = regenerate(activeModel()).entities.find(
      (e) => e.type === "solid" && e.id.startsWith(made.element.id),
    ) as { elevation?: number };
    // 3000 − the default 200 slab.
    expect(solid.elevation).toBe(2800);
  });

  it("falls back to a 200 slab when the type has no stack", () => {
    const made = createFloor([
      { x: 0, y: 0 },
      { x: 4000, y: 0 },
      { x: 4000, y: 3000 },
    ]);
    if ("refused" in made) throw new Error(made.refused);
    expect(floorThickness(activeModel(), made.element)).toBe(200);
  });

  it("⚠ reads the WALL's layer decoder, so a bad layer is dropped the same way", () => {
    const made = createFloor([
      { x: 0, y: 0 },
      { x: 4000, y: 0 },
      { x: 4000, y: 3000 },
    ]);
    if ("refused" in made) throw new Error(made.refused);
    // A layer whose `function` is not one of §4.2's five. `readLayers` drops it; a second,
    // floor-local decoder would have accepted it — which is why there is not one.
    activeModel().type(made.element.typeId)!.values[LAYERS_PARAMETER] = JSON.stringify([
      { material: "Screed", thickness: 75, function: "decorative" },
      { material: "Concrete", thickness: 200, function: "structure" },
    ]);
    expect(floorThickness(activeModel(), made.element)).toBe(200);
  });

  it("refuses a floor with no level, before minting an id", () => {
    const empty = new ElementModel(new IdMinter("bare"));
    setModel(empty);
    const made = createFloor([
      { x: 0, y: 0 },
      { x: 4000, y: 0 },
      { x: 4000, y: 3000 },
    ]);
    expect(made).toHaveProperty("refused");
    expect(empty.elements()).toEqual([]);
  });
});

/**
 * §6.1's boundary alignment — **added 2026-07-31**, replacing a hardcoded convention.
 *
 * ⚠ **Asserted against the SOLID'S ELEVATION, not against the offsets function**, and that is
 * the whole design of these tests. `floorLayerOffsets` delegates to the wall's
 * `boundaryOffsets`, so a test that checked its return value would be checking that a mapping
 * table maps — and would pass unchanged if the emitter ignored it entirely. Where the concrete
 * actually ends up is the fact a section is drawn from.
 */
describe("§6.1 — where the boundary sits in the slab", () => {
  /** A three-layer floor: 75 screed / 200 concrete / 50 insulation, top-first. */
  const STACK = [
    { material: "Screed", thickness: 75, function: "finish" as const },
    { material: "Concrete", thickness: 200, function: "structure" as const },
    { material: "Insulation", thickness: 50, function: "thermal" as const },
  ];

  /** Make a floor on a level at `levelZ` with the stack above and the given alignment. */
  function floorWith(alignment: string | undefined, levelZ = 0): Element {
    if (levelZ !== 0) {
      const upper = minter.next();
      model.addLevel({
        id: upper,
        name: "Upper",
        elevation: levelZ,
        story: true,
        generatesPlan: true,
      });
    }
    const made = createFloor(
      [
        { x: 0, y: 0 },
        { x: 4000, y: 0 },
        { x: 4000, y: 3000 },
      ],
      levelZ !== 0 ? activeModel().levels().find((l) => l.elevation === levelZ)!.id : undefined,
    );
    if ("refused" in made) throw new Error(made.refused);
    const type = activeModel().type(made.element.typeId)!;
    type.values[LAYERS_PARAMETER] = writeLayers(STACK);
    if (alignment !== undefined) type.values[FLOOR_ALIGNMENT_PARAMETER] = alignment;
    return made.element;
  }

  /** Every emitted layer solid's underside elevation, top layer first. */
  function layerBases(element: Element): number[] {
    return regenerate(activeModel())
      .entities.filter(
        (e): e is typeof e & { elevation?: number } =>
          e.type === "solid" && e.id.startsWith(`${element.id}:L`),
      )
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((e) => e.elevation ?? 0);
  }

  it("defaults to the TOP of the slab, which is what it did before it was a parameter", () => {
    // Screed 0→−75, concrete −75→−275, insulation −275→−325. The bases are the undersides.
    expect(layerBases(floorWith(undefined))).toEqual([-75, -275, -325]);
  });

  it("puts the whole build-up ABOVE the level when the boundary is the slab's bottom", () => {
    // ⚠ The distinguishing assertion: the deepest layer's underside is exactly 0, so the level
    // is the soffit. Under `top` the same layer sits at −325, so no fixture value coincides.
    expect(layerBases(floorWith("bottom"))).toEqual([250, 50, 0]);
  });

  it("sets the CORE's top out at the level, with its finish above", () => {
    // The core is the concrete alone. Its top boundary must land on 0, so the screed rides
    // above the level: screed 75→0, concrete 0→−200, insulation −200→−250.
    expect(layerBases(floorWith("coreTop"))).toEqual([0, -200, -250]);
  });

  it("sets the CORE's bottom out at the level", () => {
    // Concrete's underside on 0: screed 275→200, concrete 200→0, insulation 0→−50.
    expect(layerBases(floorWith("coreBottom"))).toEqual([200, 0, -50]);
  });

  it("⚠ measures from the LEVEL, not from zero — the alignment does not replace hosting", () => {
    // Invariant 4: move the level and the floor moves. A version that computed absolute
    // elevations from the alignment alone would pass every test above and fail this one.
    expect(layerBases(floorWith("bottom", 3000))).toEqual([3250, 3050, 3000]);
  });

  it("⚠ REFUSES a core-relative boundary when no layer is structural, and says why", () => {
    const element = floorWith("coreTop");
    activeModel().type(element.typeId)!.values[LAYERS_PARAMETER] = writeLayers([
      { material: "Screed", thickness: 75, function: "finish" },
      { material: "Insulation", thickness: 50, function: "thermal" },
    ]);
    const out = regenerate(activeModel());
    // Nothing is drawn at a guessed height…
    expect(out.entities.filter((e) => e.type === "solid" && e.id.startsWith(`${element.id}:L`)))
      .toEqual([]);
    // …and the reason names the fix, per invariant 8.
    const reason = out.reports.map((r) => r.reason).join(" ");
    expect(reason).toContain("structure");
    expect(reason).toContain("coreTop");
  });

  it("⚠ ignores an alignment that is not one of the four, rather than throwing", () => {
    // A `.ambd` written by a newer Build, or a hand-edited one. §6.1's default is the safe
    // reading — the same lenient-row discipline `readLayers` uses.
    expect(layerBases(floorWith("middleOfTheSlab"))).toEqual([-75, -275, -325]);
  });
});
