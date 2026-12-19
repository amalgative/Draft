import { describe, expect, test } from "vitest";
import { Drawing } from "./drawing";
import {
  DEFAULT_APPEARANCE,
  entityBounds,
  makeCircle,
  makeLine,
  type BlockRefEntity,
  type Entity,
} from "./entity";
import { makeBlockRefFields, nestingDepth, wouldCycle, type BlockDefinition } from "./block";
import { blockRefBounds, flattenBlockRef, refMatrix, transformEntityParts } from "./blockGeometry";
import { compose, fromTRS, applyToPoint, IDENTITY, scaleOf } from "../geometry/mat";
import { dist, pt } from "../geometry/vec";

/** A unit square from (0,0) to (10,10), based at its lower-left corner. */
function squareDef(id = "SQ", basePoint = pt(0, 0)): BlockDefinition {
  return {
    id,
    name: id,
    basePoint,
    entities: [
      makeLine("s1", pt(0, 0), pt(10, 0), "0"),
      makeLine("s2", pt(10, 0), pt(10, 10), "0"),
      makeLine("s3", pt(10, 10), pt(0, 10), "0"),
      makeLine("s4", pt(0, 10), pt(0, 0), "0"),
    ],
  };
}

function ref(
  drawing: Drawing,
  definitionId: string,
  at = pt(0, 0),
  opts: { rotation?: number; scale?: number } = {},
): BlockRefEntity {
  return {
    id: drawing.nextId(),
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields(definitionId, at, opts),
  };
}

describe("the matrix algebra nesting depends on", () => {
  test("compose applies the FIRST argument first", () => {
    // Order is the whole reason a matrix exists here: "rotate then translate" and
    // "translate then rotate" put the geometry in different places.
    const move = fromTRS(pt(10, 0), 0, 1);
    const turn = fromTRS(pt(0, 0), Math.PI / 2, 1);

    const moveThenTurn = applyToPoint(compose(move, turn), pt(0, 0));
    const turnThenMove = applyToPoint(compose(turn, move), pt(0, 0));

    expect(moveThenTurn.x).toBeCloseTo(0);
    expect(moveThenTurn.y).toBeCloseTo(10);
    expect(turnThenMove.x).toBeCloseTo(10);
    expect(turnThenMove.y).toBeCloseTo(0);
  });

  test("identity changes nothing, and scale composes multiplicatively", () => {
    expect(applyToPoint(IDENTITY, pt(3, 4))).toEqual(pt(3, 4));
    const doubled = fromTRS(pt(0, 0), 0, 2);
    const tripled = fromTRS(pt(0, 0), 0, 3);
    expect(scaleOf(compose(doubled, tripled))).toBeCloseTo(6);
  });

  test("a reference places the definition's BASE POINT on the insertion point", () => {
    // The base point is what lands where you click. Ignoring it inserts the block
    // offset by wherever its geometry happened to be drawn.
    const def = squareDef("SQ", pt(10, 10)); // based at the far corner
    const d = new Drawing("d1", "D");
    const m = refMatrix(ref(d, "SQ", pt(50, 50)), def);
    expect(applyToPoint(m, pt(10, 10))).toEqual(pt(50, 50));
    expect(applyToPoint(m, pt(0, 0))).toEqual(pt(40, 40));
  });
});

describe("references draw their definition, transformed", () => {
  function withSquare() {
    const d = new Drawing("d1", "D");
    d.setBlock(squareDef());
    return d;
  }

  test("a plain insertion reproduces the definition", () => {
    const d = withSquare();
    const parts = flattenBlockRef(ref(d, "SQ", pt(0, 0)), (id) => d.block(id));
    expect(parts).toHaveLength(4);
    expect(parts.every((p) => p.type === "line")).toBe(true);
  });

  test("scale multiplies the geometry, not just the box", () => {
    const d = withSquare();
    const b = blockRefBounds(ref(d, "SQ", pt(0, 0), { scale: 3 }), (id) => d.block(id))!;
    expect(b.maxX - b.minX).toBeCloseTo(30);
    expect(b.maxY - b.minY).toBeCloseTo(30);
  });

  test("rotation turns the contents, not only the insertion point", () => {
    const d = withSquare();
    const parts = flattenBlockRef(
      ref(d, "SQ", pt(0, 0), { rotation: Math.PI / 2 }),
      (id) => d.block(id),
    );
    // The square's (10,0) corner is at (0,10) after a quarter turn.
    const corners = parts.flatMap((p) => (p.type === "line" ? [p.a, p.b] : []));
    expect(corners.some((c) => Math.abs(c.x) < 1e-9 && Math.abs(c.y - 10) < 1e-9)).toBe(true);
  });

  test("a missing definition draws NOTHING rather than throwing", () => {
    // The reference still records where it was placed, so re-supplying the
    // definition restores it. Refusing to open the drawing would not.
    const d = new Drawing("d1", "D");
    expect(flattenBlockRef(ref(d, "GONE"), (id) => d.block(id))).toEqual([]);
    expect(blockRefBounds(ref(d, "GONE"), (id) => d.block(id))).toBeNull();
  });

  test("ignores infinite xlines when computing finite block bounds", () => {
    const d = new Drawing("d1", "D");
    d.setBlock({
      id: "MIXED",
      name: "MIXED",
      basePoint: pt(0, 0),
      entities: [
        ...squareDef("SQ").entities,
        {
          id: "xl",
          type: "xline",
          layerId: "0",
          ...DEFAULT_APPEARANCE,
          at: pt(0, 0),
          dir: pt(1, 0),
        },
      ],
    });
    const b = blockRefBounds(ref(d, "MIXED", pt(2, 3)), (id) => d.block(id));
    expect(b).toEqual({ minX: 2, minY: 3, maxX: 12, maxY: 13 });

    d.setBlock({
      id: "ONLY_XL",
      name: "ONLY_XL",
      basePoint: pt(0, 0),
      entities: [
        {
          id: "xl2",
          type: "xline",
          layerId: "0",
          ...DEFAULT_APPEARANCE,
          at: pt(0, 0),
          dir: pt(0, 1),
        },
      ],
    });
    expect(blockRefBounds(ref(d, "ONLY_XL", pt(2, 3)), (id) => d.block(id))).toBeNull();
  });
});

describe("nesting (§7.4)", () => {
  function nested() {
    const d = new Drawing("d1", "D");
    d.setBlock(squareDef("INNER"));
    // OUTER contains two references to INNER, one offset and scaled.
    d.setBlock({
      id: "OUTER",
      name: "OUTER",
      basePoint: pt(0, 0),
      entities: [
        {
          id: "n1",
          layerId: "0",
          ...DEFAULT_APPEARANCE,
          ...makeBlockRefFields("INNER", pt(0, 0)),
        } as Entity,
        {
          id: "n2",
          layerId: "0",
          ...DEFAULT_APPEARANCE,
          ...makeBlockRefFields("INNER", pt(20, 0), { scale: 0.5 }),
        } as Entity,
      ],
    });
    return d;
  }

  test("a nested reference expands all the way to leaf geometry", () => {
    const d = nested();
    const parts = flattenBlockRef(ref(d, "OUTER"), (id) => d.block(id));
    // Two inner squares, four lines each — and no blockref left in the result.
    expect(parts).toHaveLength(8);
    expect(parts.some((p) => p.type === "blockref")).toBe(false);
  });

  test("transforms COMPOSE down the tree", () => {
    const d = nested();
    // The outer reference doubles everything; the second inner one is already at
    // half scale, so it ends up at its original size, 40 units out.
    const parts = flattenBlockRef(ref(d, "OUTER", pt(0, 0), { scale: 2 }), (id) => d.block(id));
    const xs = parts.flatMap((p) => (p.type === "line" ? [p.a.x, p.b.x] : []));
    expect(Math.max(...xs)).toBeCloseTo(50); // 20*2 + 10*0.5*2
    expect(Math.min(...xs)).toBeCloseTo(0);
  });

  test("nestingDepth reports how deep the tree goes", () => {
    const d = nested();
    expect(nestingDepth("INNER", (id) => d.block(id))).toBe(0);
    expect(nestingDepth("OUTER", (id) => d.block(id))).toBe(1);
  });
});

describe("a definition may never contain itself (§7.4)", () => {
  test("wouldCycle catches the direct case", () => {
    const d = new Drawing("d1", "D");
    d.setBlock(squareDef("A"));
    expect(wouldCycle("A", "A", (id) => d.block(id))).toBe(true);
  });

  test("wouldCycle catches a TRANSITIVE cycle", () => {
    // A→B→C→A. The direct check alone misses this, and the result renders forever.
    const d = new Drawing("d1", "D");
    const withRef = (id: string, child: string): BlockDefinition => ({
      id,
      name: id,
      basePoint: pt(0, 0),
      entities: [
        {
          id: `${id}-r`,
          layerId: "0",
          ...DEFAULT_APPEARANCE,
          ...makeBlockRefFields(child, pt(0, 0)),
        } as Entity,
      ],
    });
    d.setBlock(squareDef("C"));
    d.setBlock(withRef("B", "C"));
    expect(wouldCycle("A", "B", (id) => d.block(id))).toBe(false);

    // Now make C reference A, so A→B→C→A would close the loop.
    d.setBlock(withRef("C", "A"));
    expect(wouldCycle("A", "B", (id) => d.block(id))).toBe(true);
  });

  test("the Drawing REFUSES a cyclic definition rather than storing it", () => {
    // Refused at the door, so the drawing never holds one and a save can never
    // write one out for another program to choke on.
    const d = new Drawing("d1", "D");
    const selfRef: BlockDefinition = {
      id: "LOOP",
      name: "LOOP",
      basePoint: pt(0, 0),
      entities: [
        {
          id: "r",
          layerId: "0",
          ...DEFAULT_APPEARANCE,
          ...makeBlockRefFields("LOOP", pt(0, 0)),
        } as Entity,
      ],
    };
    expect(d.setBlock(selfRef)).toBe(false);
    expect(d.block("LOOP")).toBeUndefined();
  });

  test("flatten is bounded even if a cycle got in some other way", () => {
    // A hand-edited file, or a bug in the insert-time check. A stack overflow
    // during a repaint is the worst possible way to find out.
    const bad: BlockDefinition = {
      id: "LOOP",
      name: "LOOP",
      basePoint: pt(0, 0),
      entities: [
        {
          id: "r",
          layerId: "0",
          ...DEFAULT_APPEARANCE,
          ...makeBlockRefFields("LOOP", pt(1, 0)),
        } as Entity,
      ],
    };
    const d = new Drawing("d1", "D");
    const parts = flattenBlockRef(ref(d, "LOOP"), (id) => (id === "LOOP" ? bad : undefined));
    expect(parts).toEqual([]); // terminated, not hung
  });
});

describe("the drawing keeps references in step with their definitions", () => {
  test("editing a definition updates every reference's bounds", () => {
    // The reference is not touched by the edit, so nothing but the graph connects
    // them. A stale box selects where the block used to be.
    const d = new Drawing("d1", "D");
    d.setBlock(squareDef());
    const r = ref(d, "SQ", pt(0, 0));
    d.add(r);
    expect(entityBounds(d.get(r.id)!).maxX).toBeCloseTo(10);

    d.setBlock({ ...squareDef(), entities: [makeLine("s1", pt(0, 0), pt(40, 0), "0")] });
    expect(entityBounds(d.get(r.id)!).maxX).toBeCloseTo(40);
  });

  test("a reference picks by its GEOMETRY, not its bounding box", () => {
    // An L-shaped block must not swallow a click in its empty corner.
    const d = new Drawing("d1", "D");
    d.setBlock({
      id: "L",
      name: "L",
      basePoint: pt(0, 0),
      entities: [
        makeLine("a", pt(0, 0), pt(10, 0), "0"),
        makeLine("b", pt(0, 0), pt(0, 10), "0"),
      ],
    });
    d.add(ref(d, "L", pt(0, 0)));

    expect(d.pick(pt(5, 0), 0.2)).toBeTruthy(); // on an arm
    expect(d.pick(pt(8, 8), 0.2)).toBeNull(); // in the empty corner
  });

  test("a definition still in use cannot be deleted", () => {
    // Deleting it would leave the reference drawing nothing, with nothing on
    // screen to say why.
    const d = new Drawing("d1", "D");
    d.setBlock(squareDef());
    const r = ref(d, "SQ");
    d.add(r);

    expect(d.deleteBlock("SQ")).toBe(false);
    d.remove([r.id]);
    expect(d.deleteBlock("SQ")).toBe(true);
  });

  test("usage counts references from other DEFINITIONS too", () => {
    const d = new Drawing("d1", "D");
    d.setBlock(squareDef("INNER"));
    d.setBlock({
      id: "OUTER",
      name: "OUTER",
      basePoint: pt(0, 0),
      entities: [
        {
          id: "n",
          layerId: "0",
          ...DEFAULT_APPEARANCE,
          ...makeBlockRefFields("INNER", pt(0, 0)),
        } as Entity,
      ],
    });
    expect(d.blockUsage().get("INNER")).toBe(1);
    expect(d.deleteBlock("INNER")).toBe(false);
  });
});

describe("transformEntityParts", () => {
  test("reuses the tested per-type transforms, so a circle stays a circle", () => {
    const c = makeCircle("c", pt(0, 0), 5, "0");
    const [out] = transformEntityParts(c, fromTRS(pt(10, 0), Math.PI / 4, 2));
    expect(out.type).toBe("circle");
    if (out.type === "circle") {
      expect(out.radius).toBeCloseTo(10);
      expect(dist(out.center, pt(10, 0))).toBeCloseTo(0);
    }
  });

  test("a nested REFERENCE transforms as a reference, keeping its own scale", () => {
    const d = new Drawing("d1", "D");
    const inner = ref(d, "INNER", pt(4, 0), { scale: 0.5, rotation: 0 });
    const out = transformEntityParts(inner, fromTRS(pt(0, 0), 0, 2))[0] as BlockRefEntity;
    expect(out.type).toBe("blockref");
    expect(out.scale).toEqual({ x: 1, y: 1 }); // 0.5 × 2, on both axes
    expect(out.at.x).toBeCloseTo(8);
  });
});
