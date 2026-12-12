import { describe, expect, test } from "vitest";
import { Drawing } from "./drawing";
import { makeLine, makeText, type Entity } from "./entity";
import { serialize, deserialize } from "../../io/amdr";

/**
 * ⚠⚠ **THE SCREEN AND THE PLOT MUST PAINT IN THE SAME ORDER**, and until
 * 2026-08-13 they did not.
 *
 * The screen walked `queryDisplayVisible`, which returned `rbush`'s traversal
 * order; the plot walked `space.all()`, which is a `Map` and so insertion order.
 * Neither was wrong on its own terms and nothing compared them.
 *
 * ⚠⚠ **THE POPULATION IS THE WHOLE TEST.** The two walks AGREE up to about 40
 * entities in one region and diverge from 50, because that is when the R-tree
 * splits its root. **Every fixture in this repo is smaller than 40.** A test
 * written at fixture size would have passed against the broken code and gone on
 * passing — which is precisely the trap `$INSUNITS` fell into on two real files
 * out of three, and the reason these run over a RANGE.
 */

const VIEW = { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 };

/**
 * Sizes chosen to straddle the R-tree's split, with the two smallest deliberately
 * inside the region where the OLD code also passed.
 */
const SIZES = [10, 40, 50, 120, 400, 1200];

/** `n` overlapping lines in one small region — the case order matters in. */
function stack(n: number): Drawing {
  // ⚠ Named, because `new Drawing()` leaves `name` undefined and `serialize`
  // then writes a DTO zod refuses with a bare "Required".
  const d = new Drawing("stack", "stack");
  for (let i = 0; i < n; i++) {
    d.modelSpace().put(makeLine(`e${i}`, { x: 0, y: i * 0.001 }, { x: 10, y: i * 0.001 }, "0"));
  }
  return d;
}

const ids = (list: readonly Entity[]) => list.map((e) => e.id);

describe("§8.2 and §13.1a agree about what covers what", () => {
  test.each(SIZES)("the screen and the plot walk %i entities in one order", (n) => {
    const d = stack(n);
    // The screen's walk, and the plot's.
    const screen = ids(d.queryDisplayVisible(VIEW));
    const plot = ids([...d.modelSpace().ordered()]);
    expect(screen).toEqual(plot);
  });

  test("⚠ and that order is the one the drafter authored", () => {
    // Not merely "the same" — the same as WHAT matters. Two walks agreeing on a
    // shuffled order would satisfy the test above and still put a note under the
    // wall it labels.
    const n = 400;
    const d = stack(n);
    const authored = Array.from({ length: n }, (_, i) => `e${i}`);
    expect(ids(d.queryDisplayVisible(VIEW))).toEqual(authored);
  });

  test.each(SIZES)(
    "⚠⚠ a masked note paints OVER the line it hides, in a drawing of %i",
    (n) => {
      // §8.2's background mask is an opaque fill drawn as part of the text, in
      // the same single pass — so it only hides what was painted BEFORE it.
      // Measured before the fix: over 41 drawings differing only in how much
      // unrelated geometry they held, the mask landed UNDER the line in one.
      const d = stack(n);
      d.modelSpace().put(makeLine("wall", { x: 0, y: 5 }, { x: 20, y: 5 }, "0"));
      d.modelSpace().put(makeText("note", { x: 4, y: 4 }, "NOTE", 2, "0", { background: true }));

      const order = ids(d.queryDisplayVisible(VIEW));
      expect(order.indexOf("note")).toBeGreaterThan(order.indexOf("wall"));
    },
  );
});

describe("the order survives the things that used to reshuffle it", () => {
  test("⚠ adding an entity far away does not restack a region it never touches", () => {
    // The R-tree rebalances on insert, so its traversal order changed for
    // geometry nowhere near what was added — a drafter would watch one part of
    // the drawing change which side of a fill it was on while working on
    // another.
    const d = stack(400);
    const before = ids(d.queryDisplayVisible(VIEW));
    d.modelSpace().put(makeLine("far", { x: 9000, y: 9000 }, { x: 9001, y: 9001 }, "0"));
    const after = ids(d.queryDisplayVisible(VIEW)).filter((id) => id !== "far");
    expect(after).toEqual(before);
  });

  test("⚠⚠ erasing and undoing puts the entity back where it WAS, not on top", () => {
    // Undo of an erase re-`put`s the entity. A fresh arrival number would bring
    // it back above geometry it had been underneath — an undo that changes the
    // drawing rather than restoring it.
    const d = stack(200);
    const victim = d.modelSpace().get("e50")!;
    const before = ids(d.queryDisplayVisible(VIEW));

    d.modelSpace().remove(["e50"]);
    d.modelSpace().put(victim);

    expect(ids(d.queryDisplayVisible(VIEW))).toEqual(before);
  });

  test("⚠ moving an entity does not bring it to the front", () => {
    // `put` on an existing id is an edit. A drafter dragging a line must not
    // find it has jumped over the hatch it was under.
    const d = stack(200);
    const moved = { ...d.modelSpace().get("e50")!, b: { x: 99, y: 99 } } as Entity;
    const before = ids(d.queryDisplayVisible(VIEW));
    d.modelSpace().put(moved);
    expect(ids(d.queryDisplayVisible(VIEW))).toEqual(before);
  });

  test("⚠⚠ a save and a reload paint the same drawing", () => {
    // The file's `entities` ARRAY is the arrival half of the order. If
    // `serialize` wrote storage order, or `deserialize` put them back in another,
    // a drawing would restack every time it was opened — and look fine each time.
    const d = stack(300);
    // Push one to the front and one to the back so the order under test is not
    // just "the order they were made in".
    d.modelSpace().put({ ...d.modelSpace().get("e10")!, order: 5 });
    d.modelSpace().put({ ...d.modelSpace().get("e290")!, order: -5 });
    const before = ids(d.queryDisplayVisible(VIEW));

    const reopened = deserialize(JSON.parse(JSON.stringify(serialize(d))), "d").drawing;
    expect(ids(reopened.queryDisplayVisible(VIEW))).toEqual(before);
  });

  test("⚠⚠ erase, undo, SAVE, reload — the case that needs `serialize` ordered", () => {
    /**
     * ⚠⚠ **This test exists because a teeth check FAILED TO FAIL.** Reverting
     * `serialize` to walk `space.all()` left the plain save/reload test above
     * green, so that test was not protecting the thing it named.
     *
     * Working out why found the case: arrival and `Map` insertion order agree
     * until an entity is REMOVED and PUT BACK. `remove` keeps the arrival —
     * deliberately, so undo restores the drawing — while `put` appends the key
     * to the end of the `Map`. From that moment storage order and paint order
     * are different sequences, and writing the wrong one bakes the difference
     * into the file. **Erase, undo, save, reopen: the entity comes back on top
     * of what it was under, permanently, and the drawing on screen looked right
     * the whole way.**
     */
    const d = stack(120);
    const victim = d.modelSpace().get("e5")!;
    d.modelSpace().remove(["e5"]);
    d.modelSpace().put(victim); // the undo

    const before = ids(d.queryDisplayVisible(VIEW));
    // Sanity: the undo really did restore it to the middle, not to the end —
    // otherwise this test proves nothing about the save either.
    expect(before.indexOf("e5")).toBe(5);

    const reopened = deserialize(JSON.parse(JSON.stringify(serialize(d))), "d").drawing;
    expect(ids(reopened.queryDisplayVisible(VIEW))).toEqual(before);
  });

  test("⚠ and through `adoptFrom`, which is the seam OPEN actually uses", () => {
    // The seam this repo has caught losing things twice (§18 author tags, then
    // most of the drawing). A round trip that only goes through `deserialize`
    // does not prove the app reopens the drawing stacked as it was.
    const d = stack(300);
    d.modelSpace().put({ ...d.modelSpace().get("e10")!, order: 5 });
    const before = ids(d.queryDisplayVisible(VIEW));

    const target = new Drawing("t", "t");
    target.adoptFrom(deserialize(JSON.parse(JSON.stringify(serialize(d))), "d").drawing);
    expect(ids(target.queryDisplayVisible(VIEW))).toEqual(before);
  });
});

describe("picking agrees with painting", () => {
  test("⚠⚠ a click where two entities overlap selects the TOP one", () => {
    // `pick` walked the R-tree and kept the LAST match under a comment reading
    // "Insertion order is draw order; the last match is topmost" — wrong on both
    // halves. Selecting the wrong one of two things under the pointer looks
    // exactly like selecting the right one.
    const d = stack(400);
    const under = d.modelSpace().get("e100")!;
    const over = { ...under, id: "top" } as Entity;
    d.modelSpace().put(over);

    const hit = d.modelSpace().pick(
      {
        selectable: () => true,
        visible: () => true,
        hits: () => true,
        touches: () => true,
      },
      { x: 5, y: 0.1 },
      1,
    );
    expect(hit?.id).toBe("top");
  });

  test("⚠ and follows an explicit draw order rather than arrival", () => {
    const d = stack(50);
    // e0 arrived first — bottom — but is sent to the front.
    d.modelSpace().put({ ...d.modelSpace().get("e0")!, order: 10 });
    const hit = d.modelSpace().pick(
      {
        selectable: () => true,
        visible: () => true,
        hits: () => true,
        touches: () => true,
      },
      { x: 5, y: 0.01 },
      5,
    );
    expect(hit?.id).toBe("e0");
  });
});
