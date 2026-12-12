import { describe, expect, test } from "vitest";
import { byDrawOrder, inDrawOrder, orderOf, place, renumbered } from "./drawOrder";
import { makeLine, type Entity } from "./entity";

/**
 * The draw-order arithmetic, with no space and no renderer around it.
 *
 * ⚠ The pair — `order` then ARRIVAL — is the part worth testing hard, because
 * both halves look redundant until one is removed. `drawOrderAgrees.test.ts`
 * covers what the renderers do with it.
 */

let n = 0;
function line(order?: number): Entity {
  const e = makeLine(`e${n++}`, { x: 0, y: 0 }, { x: 1, y: 1 }, "0");
  return order === undefined ? e : { ...e, order };
}

/** Arrival by position in the array the test built. */
function arrivalIn(list: readonly Entity[]) {
  const at = new Map(list.map((e, i) => [e.id, i]));
  return (id: string) => at.get(id) ?? Number.MAX_SAFE_INTEGER;
}

describe("an entity's place in the paint order", () => {
  test("absent means the ground floor, not undefined", () => {
    expect(orderOf(line())).toBe(0);
    expect(orderOf(line(-4))).toBe(-4);
  });

  test("order decides first, and arrival only breaks ties", () => {
    // Authored a, b, c; b has been sent to the back and c brought forward.
    const a = line();
    const b = line(-1);
    const c = line(2);
    const authored = [a, b, c];
    const painted = inDrawOrder(authored, arrivalIn(authored)).map((e) => e.id);
    expect(painted).toEqual([b.id, a.id, c.id]);
  });

  test("⚠ entities that share an order keep the order they arrived in", () => {
    // The ordinary case: nobody has ever run DRAWORDER, so every entity is at 0
    // and ARRIVAL is doing all the work. If this were unstable, a drawing would
    // paint differently on every reload.
    const list = Array.from({ length: 40 }, () => line());
    const painted = inDrawOrder(list, arrivalIn(list)).map((e) => e.id);
    expect(painted).toEqual(list.map((e) => e.id));
  });

  test("⚠ the comparator does not fall for -0", () => {
    // `orderOf(a) - orderOf(b)` is -0 when both are 0, and `-0 || x` takes the
    // branch — so a naive `d || tie` reads the same here. The point of the test
    // is that it stays right if somebody rewrites it that way, or wrong loudly.
    const a = line(0);
    const b = line(-0);
    const list = [a, b];
    expect(inDrawOrder(list, arrivalIn(list)).map((e) => e.id)).toEqual([a.id, b.id]);
    const reversed = [b, a];
    expect(inDrawOrder(reversed, arrivalIn(reversed)).map((e) => e.id)).toEqual([b.id, a.id]);
  });

  test("sorting never mutates what it was given", () => {
    const list = [line(3), line(1), line(2)];
    const before = list.map((e) => e.id);
    inDrawOrder(list, arrivalIn(list));
    expect(list.map((e) => e.id)).toEqual(before);
  });
});

describe("DRAWORDER's four placements", () => {
  test("front clears everything and back goes under everything", () => {
    const others = [line(-2), line(0), line(7)];
    expect(place("front", others).order).toBeGreaterThan(7);
    expect(place("back", others).order).toBeLessThan(-2);
  });

  test("⚠ front measures the OTHERS, so running it twice does not creep", () => {
    // If the moving entity were included, each run would read its own value back
    // and add one — a no-op that silently rewrites the drawing every time.
    const others = [line(0), line(1)];
    const first = place("front", others).order;
    const second = place("front", others).order;
    expect(second).toBe(first);
  });

  test("an empty space has no front and no back to find", () => {
    expect(place("front", []).order).toBe(0);
    expect(place("back", []).order).toBe(0);
  });

  test("above and under land BETWEEN the reference and its neighbour", () => {
    const ref = line(0);
    const over = line(1);
    const under = line(-1);
    const others = [under, ref, over];

    const up = place("above", others, ref).order;
    expect(up).toBeGreaterThan(0);
    expect(up).toBeLessThan(1);

    const down = place("under", others, ref).order;
    expect(down).toBeLessThan(0);
    expect(down).toBeGreaterThan(-1);
  });

  test("⚠ with nothing on that side there is no midpoint to take", () => {
    const ref = line(0);
    expect(place("above", [ref], ref).order).toBe(1);
    expect(place("under", [ref], ref).order).toBe(-1);
  });

  test("⚠ the neighbour is the NEAREST one, not any one", () => {
    // Splitting against a distant entity would jump the moving one over
    // everything in between — it would end up above things it was told to go
    // under.
    const ref = line(0);
    const near = line(1);
    const far = line(100);
    const up = place("above", [ref, near, far], ref).order;
    expect(up).toBeLessThan(1);
  });

  test("⚠⚠ a reference TIED with others cannot be expressed, and says so", () => {
    /**
     * The common case, not the exotic one: in a drawing nobody has ordered,
     * every entity sits at 0. Found by DRIVING the command — "put e0 above e3"
     * in a six-line drawing sent e0 to the very top, which is a plausible wrong
     * answer because it moved, and moved in the right direction.
     */
    const a = line();
    const ref = line();
    const b = line();
    const r = place("above", [a, ref, b], ref);
    expect(r.renumber).toBe(true);
    expect(r.order).toBe(0);
  });

  test("⚠ but the reference tying with ITSELF is not a tie", () => {
    // `others` is everything not MOVING, so the reference is in it. Counting
    // that as a tie makes every call renumber, forever.
    const ref = line(3);
    const other = line(9);
    expect(place("above", [ref, other], ref).renumber).toBe(false);
  });

  test("above and under refuse without a reference rather than guessing", () => {
    expect(() => place("above", [line()])).toThrow(/reference/);
    expect(() => place("under", [line()])).toThrow(/reference/);
  });
});

describe("⚠⚠ when the floats between two entities run out", () => {
  /**
   * DRIVEN, not reasoned about. Repeatedly splitting the same gap is what a
   * drafter does building up a detail — "just above that one", forty times.
   */
  test("halving the same gap exhausts it, and that is REPORTED", () => {
    const ref = line(0);
    // ⚠ A gap of ONE — an ordinary drawing's, the distance `front` leaves. The
    // first version of this test seeded it with `Number.MIN_VALUE`, which is
    // already exhausted, so it "passed" on the very first split and proved
    // nothing about repeated splitting.
    const ceiling = line(1);

    let others = [ref, ceiling];
    let last = 0;
    let splits = 0;
    let exhausted = false;
    // A bound above what doubles can survive (~1075 halvings from 1 down to the
    // smallest denormal), so the loop ends on the finding rather than the counter.
    for (let i = 0; i < 1200; i++) {
      const r = place("above", others, ref);
      splits++;
      if (r.renumber) {
        exhausted = true;
        break;
      }
      last = r.order;
      others = [ref, { ...line(), order: last }];
    }

    expect(exhausted).toBe(true);
    // The point is that it DOES run out, not exactly where — but running out in
    // the first handful of splits would mean the arithmetic is wrong rather than
    // the floats being finite, and that is the failure worth catching.
    expect(splits).toBeGreaterThan(100);
    expect(last).toBeGreaterThanOrEqual(0);
  });

  test("⚠ exhaustion against the NEIGHBOUR is caught too, not only against the reference", () => {
    // The midpoint of two adjacent doubles rounds to one END or the other.
    // Checking only `mid === at` lets the other case through, and that one puts
    // the entity on the WRONG SIDE of the object the drafter named.
    const at = 1;
    // ⚠ The very next double above 1. `Math.nextUp` is not in this tsconfig's
    // lib — `npm run build` said so where 5129 green assertions did not.
    const next = 1 + Number.EPSILON;
    const ref = { ...line(), order: at };
    const neighbour = { ...line(), order: next };
    const r = place("above", [ref, neighbour], ref);
    expect(r.renumber).toBe(true);
    // ⚠ And it does NOT report a value that would sit level with the neighbour.
    expect(r.order).toBe(at);
  });

  test("renumbering spreads the order out without changing what is seen", () => {
    const a = line(-9);
    const b = line(0.5);
    const c = line(0.5000001);
    const ordered = [a, b, c];
    const changes = renumbered(ordered);
    expect(changes).toEqual([
      { id: a.id, order: 0 },
      { id: b.id, order: 1 },
      { id: c.id, order: 2 },
    ]);
    // The painted sequence is the one it was given, which is the whole promise.
    const after = ordered.map((e, i) => ({ ...e, order: changes[i]?.order ?? orderOf(e) }));
    expect(inDrawOrder(after, arrivalIn(after)).map((e) => e.id)).toEqual(ordered.map((e) => e.id));
  });

  test("⚠ a drawing already tidy renumbers to nothing, not to 50,000 edits", () => {
    const ordered = [line(0), line(1), line(2)];
    expect(renumbered(ordered)).toEqual([]);
  });
});

describe("the comparator itself", () => {
  test("says which of two entities is on top", () => {
    const under = line(0);
    const over = line(1);
    const list = [under, over];
    const cmp = byDrawOrder(arrivalIn(list));
    expect(cmp(over, under)).toBeGreaterThan(0);
    expect(cmp(under, over)).toBeLessThan(0);
    expect(cmp(under, under)).toBe(0);
  });
});
