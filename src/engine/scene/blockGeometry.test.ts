import { describe, expect, test } from "vitest";
import { DEFAULT_APPEARANCE, makeCircle, makeLine, type BlockRefEntity, type Entity } from "./entity";
import { makeBlockRefFields, type BlockDefinition } from "./block";
import { flattenBlockRef, transformEntityParts } from "./blockGeometry";
import { mirrorEntity } from "../geometry/transform";
import { fromTRS } from "../geometry/mat";
import { pt } from "../geometry/vec";

/**
 * Reflections through a block reference (spec.md §7.4).
 *
 * ⚠⚠ **Every fixture here is ASYMMETRIC AND OFF-AXIS, and that is the whole
 * reason the tests have teeth.** The defect they gate is a reflection silently
 * becoming a ROTATION, and the two agree on far more geometry than is
 * comfortable:
 *
 * - a SQUARE mirrored about its own centre line is identical either way;
 * - any point with `y = 0` is identical under `diag(-1,1)` and `R(π)`.
 *
 * The neighbouring `block.test.ts` builds its fixtures from `squareDef`, which
 * is why this file does not reuse it. A fixture that cannot express the wrong
 * answer reports success for the same reason a correct implementation does.
 */

/** An L: two segments, no axis of symmetry, and no vertex on either axis. */
const LDEF: BlockDefinition = {
  id: "L",
  name: "L",
  basePoint: pt(0, 0),
  entities: [makeLine("a", pt(1, 2), pt(3, 4), "0"), makeLine("b", pt(1, 2), pt(1, 5), "0")],
};

const lookup = (id: string) => (id === "L" ? LDEF : undefined);

const r6 = (n: number) => Number(n.toFixed(6)) + 0;
const ends = (es: Entity[]) =>
  es.map((e) =>
    e.type === "line" ? `(${r6(e.a.x)},${r6(e.a.y)})-(${r6(e.b.x)},${r6(e.b.y)})` : e.type,
  );

function refTo(scale: { x: number; y: number } | number = 1, rotation = 0): BlockRefEntity {
  return {
    id: "r1",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("L", pt(0, 0), { scale, rotation }),
  };
}

describe("a reflection survives the trip through a block reference", () => {
  test("transformEntityParts under a negative determinant reflects, and does not turn", () => {
    // `fromTRS(_, 0, {x:-1, y:1})` is `diag(-1, 1)`. Decomposed by magnitude and
    // angle it reads as `R(π)`, which sends (1,2) to (-1,-2) instead of (-1,2).
    // ⚠ The y coordinates are what distinguish them, so they are not 0.
    const m = fromTRS(pt(0, 0), 0, { x: -1, y: 1 });
    const [got] = transformEntityParts(makeLine("a", pt(1, 2), pt(3, 4), "0"), m);
    expect(ends([got])[0]).toBe("(-1,2)-(-3,4)");
  });

  test("a reference STORED with a negative scale DRAWS reflected", () => {
    // ⚠⚠ This is the case DXF import produces. §7.4: 76 references across two of
    // the real drawings carry `-1`, and reading code 42 correctly is only half the
    // fix — before this, every one of them still drew as a rotated copy.
    expect(ends(flattenBlockRef(refTo({ x: -1, y: 1 }), lookup))).toEqual([
      "(-1,2)-(-3,4)",
      "(-1,2)-(-1,5)",
    ]);
  });

  test("MIRROR on a reference agrees with MIRROR on what it draws", () => {
    // The property that makes the whole thing honest, and it needs no expected
    // values: mirroring the placement must equal mirroring the geometry. Anything
    // that reflects the insertion point but not the contents fails here.
    const a1 = pt(0, 0);
    const a2 = pt(0, 1);
    const r = refTo();
    const viaContents = flattenBlockRef(r, lookup).map((e) => mirrorEntity(e, a1, a2));
    const viaReference = flattenBlockRef(mirrorEntity(r, a1, a2) as BlockRefEntity, lookup);
    expect(ends(viaReference)).toEqual(ends(viaContents));
  });

  test("and agrees about an oblique axis, where the rotation is not π", () => {
    // ⚠ A mirror about x=0 or y=0 makes the wrong answer differ from the right
    // one by a half turn, which is a suspiciously tidy number to test against.
    // 30° keeps the two apart without either being special.
    const a1 = pt(0, 0);
    const a2 = pt(Math.cos(Math.PI / 6), Math.sin(Math.PI / 6));
    const r = refTo(1, 0.4);
    const viaContents = flattenBlockRef(r, lookup).map((e) => mirrorEntity(e, a1, a2));
    const viaReference = flattenBlockRef(mirrorEntity(r, a1, a2) as BlockRefEntity, lookup);
    expect(ends(viaReference)).toEqual(ends(viaContents));
  });

  test("mirroring twice is the identity, scale and rotation both", () => {
    const a1 = pt(0, 0);
    const a2 = pt(2, 1);
    const once = mirrorEntity(refTo({ x: 2, y: 2 }, 0.3), a1, a2) as BlockRefEntity;
    const twice = mirrorEntity(once, a1, a2) as BlockRefEntity;
    expect(once.scale.y).toBe(-2);
    expect(twice.scale).toEqual({ x: 2, y: 2 });
    expect(r6(twice.rotation)).toBe(0.3);
  });

  test("a reflected reference still draws the same LENGTHS", () => {
    // ⚠ A reflection is an isometry. This is the cheap check that the flip was
    // not implemented as a scale by a negative number somewhere that also
    // resizes — it would pass every coordinate test above if the factor were 1.
    const plain = flattenBlockRef(refTo(), lookup);
    const flipped = flattenBlockRef(refTo({ x: -1, y: 1 }), lookup);
    const len = (e: Entity) => (e.type === "line" ? r6(Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y)) : 0);
    expect(flipped.map(len)).toEqual(plain.map(len));
  });

  test("a circle in a reflected reference keeps its radius", () => {
    // A circle cannot show a reflection — which is the point. It can show a
    // reflection implemented as something that is not an isometry.
    const def: BlockDefinition = {
      id: "C",
      name: "C",
      basePoint: pt(0, 0),
      entities: [makeCircle("c", pt(3, 4), 2, "0")],
    };
    const r: BlockRefEntity = {
      id: "r2",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("C", pt(0, 0), { scale: { x: -1, y: 1 } }),
    };
    const [out] = flattenBlockRef(r, (id) => (id === "C" ? def : undefined));
    expect(out.type).toBe("circle");
    if (out.type !== "circle") return;
    expect(out.radius).toBe(2);
    expect([r6(out.center.x), r6(out.center.y)]).toEqual([-3, 4]);
  });
});
