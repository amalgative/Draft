import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { deserialize, serialize } from "../../io/amdr";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  makeText,
  type ArrayEntity,
  type Entity,
} from "./entity";
import { defaultLayers } from "./layer";
import { defaultTextStyles } from "./textStyle";
import { defaultDimStyles } from "./dimStyle";
import { makeDimensionFields } from "./dimension";
import { makeHatchFields } from "./hatch";
import { makeBlockRefFields } from "./block";
import { pt } from "../geometry/vec";
import { extractForWblock } from "./wblock";
import { drawingFrom } from "../../commands/file/wblockCommand";
import { newMaterial } from "./materialEdit";

/**
 * §7.8's extraction: WHICH objects leave, and what has to leave with them.
 *
 * ⚠ **Every fixture holds something that must NOT travel**, which is the half a
 * symmetric one cannot test: a drawing whose every layer is used cannot tell "the
 * layers it uses" from "the layers", and a selection that is the whole drawing
 * cannot tell a closure from a copy.
 */
const P = pt;

function drawing(): Drawing {
  const d = new Drawing("src", "Source");
  d.setLayers([
    ...defaultLayers(),
    { ...defaultLayers()[0], id: "A-WALL", name: "A-WALL", color: "#ff0000" },
    { ...defaultLayers()[0], id: "UNUSED", name: "UNUSED", color: "#00ff00" },
  ]);
  return d;
}

describe("what leaves, and what stays", () => {
  it("takes the selection and the layers it is ON, and no others", () => {
    const d = drawing();
    d.addMany([
      makeLine("a", P(10, 10), P(20, 10), "A-WALL"),
      makeCircle("b", P(15, 15), 2, "0"),
      makeLine("elsewhere", P(90, 90), P(99, 99), "UNUSED"),
    ]);

    const c = extractForWblock(d, [d.get("a")!, d.get("b")!], P(10, 10));
    expect(c.entities.map((e) => e.id).sort()).toEqual(["a", "b"]);
    // UNUSED is in the drawing and is not used by what left.
    expect(c.layers.map((l) => l.id).sort()).toEqual(["0", "A-WALL"]);
  });

  it("puts the BASE POINT at the origin", () => {
    const d = drawing();
    d.add(makeLine("a", P(10, 10), P(20, 10), "0"));

    const c = extractForWblock(d, [d.get("a")!], P(10, 10));
    const line = c.entities[0] as ReturnType<typeof makeLine>;
    expect(line.a).toEqual({ x: 0, y: 0 });
    expect(line.b).toEqual({ x: 10, y: 0 });
    // ⚠ The SOURCE drawing is untouched — WBLOCK is a write (§7.8).
    const original = d.get("a") as ReturnType<typeof makeLine>;
    expect(original.a).toEqual({ x: 10, y: 10 });
  });

  it("takes the text style its text uses, and not the others", () => {
    const d = drawing();
    d.setTextStyles([
      ...defaultTextStyles(),
      { ...defaultTextStyles()[0], id: "Titles", name: "Titles" },
      { ...defaultTextStyles()[0], id: "Notes", name: "Notes" },
    ]);
    d.add(makeText("t", P(0, 0), "ROOM", 2.5, "0", { styleId: "Titles" }));

    const c = extractForWblock(d, [d.get("t")!], P(0, 0));
    expect(c.textStyles.map((s) => s.id)).toEqual(["Titles"]);
  });

  it("takes the text style a travelling DIMENSION STYLE names — the style of a style", () => {
    const d = drawing();
    d.setTextStyles([
      ...defaultTextStyles(),
      { ...defaultTextStyles()[0], id: "Dims", name: "Dims" },
    ]);
    d.setDimStyles([
      ...defaultDimStyles(),
      { ...defaultDimStyles()[0], id: "Detail", name: "Detail", textStyleId: "Dims" },
    ]);
    const dim: Entity = {
      id: "d1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("linear", P(0, 0), P(10, 0), P(5, 5), { styleId: "Detail" }),
    };
    d.add(dim);

    const c = extractForWblock(d, [dim], P(0, 0));
    expect(c.dimStyles.map((s) => s.id)).toEqual(["Detail"]);
    // Nothing in the file is IN this text style — the dimension style is, and a
    // file carrying the one without the other renders every dimension in a
    // substituted font.
    expect(c.textStyles.map((s) => s.id)).toEqual(["Dims"]);
  });

  it("takes block definitions transitively, and the layers INSIDE them", () => {
    const d = drawing();
    d.setBlock({
      id: "leaf",
      name: "leaf",
      basePoint: P(0, 0),
      entities: [makeLine("in-leaf", P(0, 0), P(1, 0), "A-WALL")],
    });
    d.setBlock({
      id: "outer",
      name: "outer",
      basePoint: P(0, 0),
      entities: [
        {
          id: "nested",
          layerId: "0",
          ...DEFAULT_APPEARANCE,
          ...makeBlockRefFields("leaf", P(0, 0)),
        },
      ],
    });
    const ref: Entity = {
      id: "r",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("outer", P(5, 5)),
    };
    d.add(ref);

    const c = extractForWblock(d, [ref], P(0, 0));
    expect(c.blocks.map((b) => b.id).sort()).toEqual(["leaf", "outer"]);
    // A-WALL is used by nothing outside the nested definition, and the symbol
    // draws in the wrong colour without it.
    expect(c.layers.map((l) => l.id).sort()).toEqual(["0", "A-WALL"]);
  });
});

describe("what the selection cannot draw without (§7.8)", () => {
  it("takes an ARRAY's sources, which are not selectable and could not have been picked", () => {
    const d = drawing();
    const source = makeLine("S", P(0, 0), P(2, 0), "0");
    const array: ArrayEntity = {
      id: "A",
      type: "array",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: P(0, 0),
      sourceIds: ["S"],
      params: {
        kind: "rectangular",
        columns: 3,
        rows: 2,
        columnSpacing: 10,
        rowSpacing: 5,
        angle: 0,
      },
      placements: [],
    };
    d.addMany([source, array]);

    // The ARRAY alone is what a drafter selects — the source is consumed.
    const c = extractForWblock(d, [array], P(0, 0));
    expect(c.entities.map((e) => e.id).sort()).toEqual(["A", "S"]);
  });

  it("does NOT take a dimension's measured geometry — it follows, and it caches", () => {
    const d = drawing();
    const line = makeLine("measured", P(0, 0), P(10, 0), "0");
    const dim: Entity = {
      id: "d1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("linear", P(0, 0), P(10, 0), P(5, 5), {
        styleId: "Standard",
        // ⚠ REAL associativity refs. Written with an invented option name at
        // first, which `tsc` caught — and the test would otherwise have passed
        // for the wrong reason, since a dimension with no refs has no edges to
        // follow and nothing to leave behind.
        ref1: { entityId: "measured", gripIndex: 0 },
        ref2: { entityId: "measured", gripIndex: 1 },
      }),
    };
    d.addMany([line, dim]);

    const c = extractForWblock(d, [dim], P(0, 0));
    // §8.4's state for a dimension whose geometry is gone, reached another way:
    // it draws what it last measured and stops following anything.
    expect(c.entities.map((e) => e.id)).toEqual(["d1"]);
  });

  it("does NOT take a hatch's boundary — the loops are cached on the hatch", () => {
    const d = drawing();
    const boundary = makeCircle("bnd", P(0, 0), 5, "0");
    const hatch: Entity = {
      id: "h",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields(["bnd"], [[P(0, 0), P(5, 0), P(5, 5), P(0, 5)]], {}),
    };
    d.addMany([boundary, hatch]);

    const c = extractForWblock(d, [hatch], P(0, 0));
    expect(c.entities.map((e) => e.id)).toEqual(["h"]);
  });
});

describe("the file it writes", () => {
  it("opens as a drawing whose objects are where the base point put them", () => {
    const d = drawing();
    d.addMany([
      makeLine("a", P(10, 10), P(20, 10), "A-WALL"),
      makeLine("elsewhere", P(90, 90), P(99, 99), "UNUSED"),
    ]);

    const c = extractForWblock(d, [d.get("a")!], P(10, 10));
    const out = drawingFrom(c, "part", d.handleWatermark);
    const { drawing: back } = deserialize(
      JSON.parse(JSON.stringify(serialize(out))),
      "loaded",
    );

    expect([...back.all()].map((e) => e.id)).toEqual(["a"]);
    expect((back.get("a") as ReturnType<typeof makeLine>).a).toEqual({ x: 0, y: 0 });
    // The layer travelled WITH ITS COLOUR — a file whose objects resolve through
    // a substituted layer is a file that looks different.
    expect(back.layer("A-WALL")?.color).toBe("#ff0000");
    expect(back.layer("UNUSED")).toBeUndefined();
  });

  it("names an ACTIVE LAYER that exists in it", () => {
    const d = drawing();
    d.setActiveLayer("UNUSED");
    d.add(makeLine("a", P(0, 0), P(1, 0), "A-WALL"));

    const c = extractForWblock(d, [d.get("a")!], P(0, 0));
    const out = drawingFrom(c, "part", d.handleWatermark);
    // The source drawing's active layer did not travel — it is not used by
    // anything written — so the file must not name it. ⚠ `setLayers` is what
    // guarantees this, not WBLOCK: a mutation run showed the line that set it
    // here was dead, and the property is asserted rather than the mechanism.
    expect(c.layers.map((l) => l.id)).toEqual(["A-WALL"]);
    expect(out.activeLayer).toBe("A-WALL");
    expect(out.layer(out.activeLayer)).toBeDefined();
  });

  it("carries the handle watermark, so the next object drawn cannot collide", () => {
    const d = drawing();
    const id = d.nextId();
    d.add(makeLine(id, P(0, 0), P(1, 0), "0"));

    const c = extractForWblock(d, [d.get(id)!], P(0, 0));
    const out = drawingFrom(c, "part", d.handleWatermark);
    expect(out.handleWatermark).toBe(d.handleWatermark);
    // And the proof of what that is FOR: the next id the written file mints is
    // one nothing in it already carries.
    expect([...out.all()].map((e) => e.id)).not.toContain(out.nextId());
  });

  it("carries referenced entity and layer materials and omits unreferenced ones", () => {
    const d = drawing();
    const steel = { ...newMaterial("mat-steel", "Steel") };
    const brick = { ...newMaterial("mat-brick", "Brick") };
    const unused = { ...newMaterial("mat-unused", "Unused") };
    d.setMaterials([steel, brick, unused]);
    d.updateLayer("A-WALL", { material: brick.id });
    const ent = { ...makeLine("m", P(0, 0), P(5, 0), "A-WALL"), material: steel.id };
    d.add(ent);

    const c = extractForWblock(d, [ent], P(0, 0));
    expect(c.materials?.map((m) => m.id).sort()).toEqual(["mat-brick", "mat-steel"]);
    const out = drawingFrom(c, "part", d.handleWatermark);
    expect(out.materials().map((m) => m.id).sort()).toEqual(["mat-brick", "mat-steel"]);
  });
});
