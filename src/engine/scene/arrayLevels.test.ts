import { describe, expect, it } from "vitest";
import { rectangular, type Placement } from "./array";
import { arrayItems, arrayPlacements } from "./arrayEntity";
import { translateEntity, rotateEntity, cloneEntities } from "../geometry/transform";

/**
 * ⚠ The same lambda `Drawing.arrayItems` passes, rebuilt here rather than
 * imported — it is defined inline there, and reaching for a `transform` export
 * that does not exist is what the first draft of this file did.
 */
const place = (source: Entity, offset: { x: number; y: number }, turn: number, about: { x: number; y: number }): Entity => {
  const moved = translateEntity(source, offset.x, offset.y);
  if (!turn) return moved;
  return rotateEntity(moved, { x: about.x + offset.x, y: about.y + offset.y }, turn);
};
import { makeLine } from "./entity";
import type { Entity, EntityId } from "./entity";

/**
 * §6.10's THIRD AXIS — `levels` and `levelSpacing` in, `Placement.elevation` out.
 *
 * ## ⚠⚠ THE FIELD IS SEPARATE BECAUSE WIDENING `offset` WOULD BE INVISIBLE
 *
 * Making `offset` three-component would have changed the meaning of every line
 * that already reads it **without changing one of them** — `tsc` green, the diff
 * empty at those sites, nothing altered for a mutation test to find. *A consumer
 * that ignores `elevation` is a flat array, which is today's behaviour and is
 * fine. A consumer that ignores a widened `offset` is a silently wrong one.*
 *
 * ## ⚠⚠ AND THE RULE THIS FILE EXISTS TO HOLD
 *
 *     item.elevation = (source.elevation ?? 0) + (placement.elevation ?? 0)
 *
 * `Placement.elevation` is relative and `Entity.elevation` is absolute — one
 * noun, two things. **An `=` where there should be a `+` puts every level-2 item
 * at the source's own height, and passes every test whose source sits at zero.**
 * Which is most of them, so the source below deliberately does not.
 */

let n = 0;
const nextId = () => `a${++n}` as EntityId;

const ok = (r: Placement[] | { refused: string }): Placement[] => {
  if ("refused" in r) throw new Error(`refused: ${r.refused}`);
  return r;
};
const why = (r: Placement[] | { refused: string }): string =>
  "refused" in r ? r.refused : "(not refused)";

describe("⚠⚠ a third count and a third spacing, not a z on the offset", () => {
  it("⚠ two levels of a 2 × 1 grid is four placements", () => {
    expect(ok(rectangular(2, 1, 10, 0, 2, 100))).toHaveLength(4);
  });

  it("⚠⚠ LEVEL-MAJOR: item 2 is beside item 1, not above it", () => {
    /**
     * ⚠ §6.10's ordering rule is that "the third one" means what a drafter
     * counts — along a row, then up the rows, then up the storeys. Levels as the
     * innermost loop would make item 2 the one ABOVE item 1, which is the same
     * argument that settled row-major, one axis further out.
     */
    const ps = ok(rectangular(2, 1, 10, 0, 2, 100));
    expect(ps[1].offset).toEqual({ x: 10, y: 0 });
    expect(ps[1].elevation).toBeUndefined();
    expect(ps[2].elevation).toBe(100);
  });

  it("⚠⚠ the ground level carries NO elevation field at all", () => {
    // ⚠ Sparse, absent-means-0, exactly as `Entity.elevation` is. A one-level
    // array must produce the placements it did before this existed, field for
    // field, or every older drawing serialises differently for no reason.
    const flat = ok(rectangular(2, 2, 10, 10));
    expect(flat.every((p) => !("elevation" in p))).toBe(true);
    expect(flat).toEqual(ok(rectangular(2, 2, 10, 10, 1, 0)));
  });

  it("⚠ `offset` stays two-component, which is the whole point", () => {
    const ps = ok(rectangular(1, 1, 0, 0, 3, 50));
    expect(Object.keys(ps[2].offset).sort()).toEqual(["x", "y"]);
  });

  it("⚠⚠ 1 × 1 × 3 is a real array, where 1 × 1 was a refusal", () => {
    // ⚠ A single column of storeys is exactly what this feature is for, and the
    // old guard would have called it "just the object itself".
    expect(ok(rectangular(1, 1, 0, 0, 3, 50))).toHaveLength(3);
    expect(why(rectangular(1, 1, 0, 0))).toMatch(/just the object itself/);
  });

  it("⚠ a zero level spacing is refused, like the other two axes", () => {
    expect(why(rectangular(2, 1, 10, 0, 3, 0))).toMatch(/level spacing is zero/);
  });

  it("⚠ and a level spacing of zero on a ONE-level array is not a refusal", () => {
    // Nothing would stack: there is only the ground floor.
    expect(ok(rectangular(2, 1, 10, 0, 1, 0))).toHaveLength(2);
  });
});

describe("⚠⚠ ADD, never assign — the rule a green tsc cannot hold", () => {
  /**
   * ⚠ The source sits at 40 ON PURPOSE. With a source at zero, `=` and `+` agree
   * on every item and this whole file would pass while the rule was broken.
   */
  const source = (): Entity => ({
    ...makeLine(nextId(), { x: 0, y: 0 }, { x: 1, y: 0 }, "0"),
    elevation: 40,
  });

  const items = (levels: number, spacing: number): Entity[] => {
    const src = source();
    const ps = ok(rectangular(1, 1, 0, 0, levels, spacing));
    return arrayItems(
      { id: nextId(), sourceIds: [src.id], at: { x: 0, y: 0 }, placements: ps },
      (id) => (id === src.id ? src : undefined),
      place,
    );
  };

  it("⚠⚠ a level-2 item is at the SOURCE's height plus the placement's", () => {
    const es = items(3, 100);
    // 40 + 0, 40 + 100, 40 + 200. Assignment would give 40, 100, 200 — and the
    // first would still be right, which is how this hides.
    expect(es.map((e) => e.elevation)).toEqual([40, 140, 240]);
  });

  it("⚠⚠ the GROUND item keeps the source's own elevation untouched", () => {
    expect(items(2, 100)[0].elevation).toBe(40);
  });

  it("⚠ a source with NO elevation gives the placement's own height", () => {
    const src = makeLine(nextId(), { x: 0, y: 0 }, { x: 1, y: 0 }, "0");
    const es = arrayItems(
      {
        id: nextId(),
        sourceIds: [src.id],
        at: { x: 0, y: 0 },
        placements: ok(rectangular(1, 1, 0, 0, 2, 75)),
      },
      (id) => (id === src.id ? src : undefined),
      place,
    );
    expect(es.map((e) => e.elevation ?? 0)).toEqual([0, 75]);
  });

  it("⚠⚠ a FLAT array does not give its items an elevation they did not have", () => {
    // ⚠ The absent-means-0 half. An item that gains `elevation: 0` where it had
    // none serialises differently and compares unequal, for no drafter-visible
    // reason.
    const src = makeLine(nextId(), { x: 0, y: 0 }, { x: 1, y: 0 }, "0");
    const es = arrayItems(
      {
        id: nextId(),
        sourceIds: [src.id],
        at: { x: 0, y: 0 },
        placements: ok(rectangular(2, 1, 10, 0)),
      },
      (id) => (id === src.id ? src : undefined),
      place,
    );
    expect(es.every((e) => e.elevation === undefined)).toBe(true);
  });
});

describe("⚠⚠ the two places that rebuilt a Placement by naming its fields", () => {
  it("⚠⚠ a ROTATED grid keeps its levels", () => {
    /**
     * ⚠ `arrayPlacements` used to return `{ offset: …, turn: p.turn }` — a
     * correct-looking line that would have dropped a third field the day one
     * arrived, silently, on every rotated array only. The rotation is about the
     * VERTICAL axis, so a storey stays at its own height.
     */
    const ps = arrayPlacements(
      {
        kind: "rectangular",
        columns: 2,
        rows: 1,
        columnSpacing: 10,
        rowSpacing: 0,
        angle: Math.PI / 2,
        levels: 2,
        levelSpacing: 100,
      },
      { x: 0, y: 0 },
    );
    const got = ok(ps);
    expect(got).toHaveLength(4);
    expect(got.map((p) => p.elevation)).toEqual([undefined, undefined, 100, 100]);
    // The plan really did turn a quarter: (10, 0) is now (0, 10).
    expect(got[1].offset.x).toBeCloseTo(0, 9);
    expect(got[1].offset.y).toBeCloseTo(10, 9);
  });

  it("⚠ an UNROTATED grid reaches the same placements by the other branch", () => {
    const ps = ok(
      arrayPlacements(
        {
          kind: "rectangular",
          columns: 2,
          rows: 1,
          columnSpacing: 10,
          rowSpacing: 0,
          angle: 0,
          levels: 2,
          levelSpacing: 100,
        },
        { x: 0, y: 0 },
      ),
    );
    expect(ps.map((p) => p.elevation)).toEqual([undefined, undefined, 100, 100]);
  });

  it("⚠⚠ and COPYING an array keeps them — `cloneEntities` cloned by field list too", () => {
    /**
     * ⚠⚠ **This test named the wrong operation first, and passed.** It used
     * `translateEntity`, which does not touch the placements at all — so it went
     * green with `cloneEntities` still dropping the field, and would have shipped
     * as decoration. **A teeth-check found it: reverting the fix left it
     * passing.** The consumer is COPY, not MOVE.
     *
     * ⚠ Which is the lesson one level up — *enumerate the consumers of the TYPE,
     * not the call sites of the change* — arriving in the test rather than in the
     * code, where it is harder to see because nothing fails.
     */
    const arr = {
      id: nextId(),
      type: "array" as const,
      layerId: "0",
      sourceIds: [nextId()],
      at: { x: 0, y: 0 },
      placements: ok(rectangular(2, 1, 10, 0, 2, 100)),
      params: {
        kind: "rectangular" as const,
        columns: 2,
        rows: 1,
        columnSpacing: 10,
        rowSpacing: 0,
        angle: 0,
        levels: 2,
        levelSpacing: 100,
      },
    };
    let k = 0;
    const [copy] = cloneEntities([arr as unknown as Entity], () => `c${++k}`);
    const after = (copy as unknown as { placements: Placement[] }).placements;
    expect(after.map((p) => p.elevation)).toEqual([undefined, undefined, 100, 100]);
    // ⚠ And still a deep copy: the clone must not share the original's cache.
    expect(after).not.toBe(arr.placements);
  });
});

describe("⚠⚠ and the levels survive a SAVE, or they exist only until reload", () => {
  /**
   * ⚠⚠ **THIS COMMENT FIRST SAID A THING THAT IS NOT TRUE OF THIS CODEBASE**, so
   * it says what is: *"`amdr.ts` validates rows with zod, and a schema that does
   * not know a field DROPS it."* **It does not.** `EntityRow.data` is a
   * `z.string()` — the entity is JSON *inside* a string, so the validator never
   * sees these fields at all, and `amdr.ts`'s own header says so at line 64.
   *
   * ⚠ Left in rather than deleted, because it was written minutes after
   * declining to put a *"dynamic import, like pdf.js"* sentence in `imageHost`
   * for being **a true-sounding sentence about a hazard that module does not
   * have.** Same defect, one file later, in the direction that is harder to see:
   * the test PASSED, so nothing objected.
   *
   * ⚠ What this therefore does and does not prove: it cannot catch a schema
   * dropping a field, because no schema can. It catches `serialize` or
   * `deserialize` NORMALISING one away — the sparse `elevation` in particular,
   * which an "absent means 0" round trip could helpfully fill in and thereby
   * change every array on reload. Cheap, and honest about being narrow.
   */
  it("⚠ `levels`/`levelSpacing` and every `elevation` come back, sparseness intact", async () => {
    const { Drawing } = await import("./drawing");
    const { serialize, deserialize } = await import("../../io/amdr");
    const d = new Drawing("a", "A");
    const src = makeLine(nextId(), { x: 0, y: 0 }, { x: 1, y: 0 }, "0");
    d.addMany([src]);
    const arr = {
      id: nextId(),
      type: "array" as const,
      layerId: "0",
      sourceIds: [src.id],
      at: { x: 0, y: 0 },
      placements: ok(rectangular(2, 1, 10, 0, 2, 100)),
      params: {
        kind: "rectangular" as const,
        columns: 2,
        rows: 1,
        columnSpacing: 10,
        rowSpacing: 0,
        angle: 0,
        levels: 2,
        levelSpacing: 100,
      },
    };
    d.addMany([arr as unknown as Entity]);
    const back = deserialize(JSON.parse(JSON.stringify(serialize(d))), "a2").drawing;
    const got = [...back.modelSpace().all()].find((e) => e.type === "array") as unknown as {
      placements: Placement[];
      params: { levels?: number; levelSpacing?: number };
    };
    expect(got, "the array did not come back at all").toBeDefined();
    expect(got.params.levels).toBe(2);
    expect(got.params.levelSpacing).toBe(100);
    expect(got.placements.map((p) => p.elevation)).toEqual([undefined, undefined, 100, 100]);
  });
});
