import { describe, expect, test } from "vitest";
import { Drawing } from "./drawing";
import { makeText, type Entity } from "./entity";
import { scaleOffsetAt, withScaleOffset } from "./annotative";
import { deserialize, serialize } from "../../io/amdr";
import { pt } from "../geometry/vec";

/**
 * ⚠⚠ **DOES A NUDGE SURVIVE THE TWO SEAMS THAT HAVE LOST FIELDS BEFORE?**
 *
 * A new field on `EntityBase` is only real if it comes back. This repo has
 * already shipped a load that dropped most of a drawing at the seam between
 * `deserialize` and the live `Drawing`, and a renderer the compiler never asked
 * for. **Neither `tsc` nor any existing test asks whether an optional field
 * round-trips** — an entity missing it is a perfectly good entity.
 *
 * ⚠ Two seams, separately, because they fail differently: `derive` runs on every
 * store and could drop it silently on the next edit, while the file format could
 * write it and never read it back.
 */

const nudged = (d: Drawing): Entity =>
  withScaleOffset(
    { ...makeText(d.nextId(), pt(10, 10), "ROOM 204", 2.5, d.activeLayer), annotative: true, scales: [1, 0.5] } as Entity,
    1,
    3,
    -2,
  );

describe("a per-scale nudge survives", () => {
  test("⚠⚠ being STORED — derive must not drop it", () => {
    const d = new Drawing("d1", "D");
    const e = nudged(d);
    d.add(e);
    expect(
      scaleOffsetAt(d.get(e.id) as Entity, 1),
      "derive dropped the nudge on the way in",
    ).toEqual({ dx: 3, dy: -2 });
  });

  test("⚠⚠ a SAVE and a RELOAD", () => {
    const d = new Drawing("d1", "D");
    const e = nudged(d);
    d.add(e);
    const round = deserialize(JSON.parse(JSON.stringify(serialize(d))), "d1");
    // ⚠ Through JSON, not the object the writer returned: a field the writer
    // holds and the FORMAT cannot express would pass an in-memory comparison.
    expect(round.skipped, "rows were skipped, so the entity may not be the one asked about").toBe(0);
    const got = round.drawing.get(e.id) as Entity | undefined;
    expect(got, "the entity itself did not come back, so this measures nothing").toBeDefined();
    if (!got) return;
    expect(scaleOffsetAt(got, 1), "the file lost the nudge").toEqual({ dx: 3, dy: -2 });
    // ⚠ And the AUTHORED point came back too — a round trip that stored the
    // displayed position instead would satisfy the line above and be wrong.
    expect((got as unknown as { at: { x: number } }).at.x).toBe(10);
  });
});
