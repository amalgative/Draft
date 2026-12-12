import { describe, expect, it } from "vitest";
import {
  canOffsetPerScale,
  scaleOffsetAt,
  scalesOf,
  withoutScale,
  withScaleOffset,
} from "./annotative";
import { Drawing } from "./drawing";
import { DEFAULT_APPEARANCE, makeLine, makeText, type Entity } from "./entity";
import { makeDimensionFields } from "./dimension";
import { makeHatchFields } from "./hatch";
import { translateEntity } from "../geometry/transform";
import { pt } from "../geometry/vec";

/**
 * ⚠⚠ **§8.8's PER-SCALE POSITION — a label nudged clear of a wall at 1/8" stays
 * centred at 1/4".**
 *
 * §8.8 records it as not built and raises the question it does not settle:
 * *"WHICH position. A text entity has one insertion point, a dimension has three
 * defining points and a line point, and a hatch has none at all."*
 *
 * ⚠ **The answer is not to have one.** An OFFSET is well defined over all three
 * without enumerating them, because `translateEntity` already knows which points
 * each type has. **A delta, not a placement** — the reference application stores an
 * absolute `Location` per scale, and a delta was chosen because it FOLLOWS the object
 * when the object moves, where a placement would be left behind by every MOVE
 * that forgot to rewrite it.
 *
 * ⚠⚠ **Only a GRIP authors one.** The format owner: *"you can only modify the
 * representation that matches the current annotation scale with grip editing.
 * Standard editing commands, such as MOVE and SCALE, cannot be used to modify
 * representations of an annotative object."* **So `translateEntity`'s twelve
 * callers keep their behaviour** — `wblock`, the clipboard and the node graph
 * are not a drafter nudging a label.
 */

const anno = <T extends Entity>(e: T): T => ({ ...e, annotative: true, scales: [1, 0.5] }) as T;

const label = (): Entity => anno(makeText("t1", pt(10, 10), "ROOM 204", 2.5, "0"));

describe("⚠⚠ which types can carry a nudge, and which REFUSE", () => {
  it("text, block references and tables can", () => {
    expect(canOffsetPerScale(label())).toBe(true);
  });

  it("⚠⚠ a HATCH cannot — it has no position at all", () => {
    /**
     * §8.8's own words. ⚠ `translateEntity` on a hatch moves its LOOPS, and a
     * hatch's boundary is model geometry — nudging it per scale would move the
     * hatched REGION, not a label. **The refusal is the honest answer, not a
     * gap**: there is nothing here that a nudge could mean.
     */
    const hatch = anno({
      id: "h1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([], [[pt(0, 0), pt(4, 0), pt(4, 4), pt(0, 4)]], { patternName: "ANSI31" }),
    } as unknown as Entity);
    expect(canOffsetPerScale(hatch)).toBe(false);
    // ⚠ And the writer refuses too, not merely the predicate — a caller that
    // skipped the check must not be able to store one anyway.
    expect(withScaleOffset(hatch, 1, 5, 5)).toBe(hatch);
  });

  it("⚠⚠ a DIMENSION cannot, and the reason is MEASURED not argued", () => {
    /**
     * ⚠⚠ **Its points belong to its ASSOCIATIVITY.** `recomputeDimension`
     * rewrites `origin1`, `origin2`, `vertex` and `linePoint` from the refs, so
     * an offset applied to them is **silently reverted the next time anything
     * touches the geometry it measures** — no edit, no undo entry, nothing to
     * look at, and the stored `measurement` right the whole time.
     *
     * ⚠ **This is a limitation of DRAFT, not of the idea.** The reference application
     * stores per-scale data for dimensions — `ACDB_ALDIMOBJECTCONTEXTDATA_CLASS`, 124
     * records across the three real drawings — by carrying a separate text
     * LOCATION rather than moving the defining points. Draft has no
     * text-position field; `textOverride` is the text CONTENT.
     */
    const dim = anno({
      id: "d1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("linear" as never, pt(0, 0), pt(100, 0), pt(50, 20), {
        measurement: 100,
      } as never),
    } as unknown as Entity);
    expect(canOffsetPerScale(dim)).toBe(false);
    expect(withScaleOffset(dim, 1, 5, 5)).toBe(dim);
  });

  it("⚠⚠ a dimension's points really ARE rewritten out from under a nudge", () => {
    /**
     * ⚠⚠ **The measurement behind the refusal above**, asserted rather than
     * cited — so if associativity ever stops owning those points, this fails and
     * the refusal gets re-examined instead of standing on a stale reason.
     *
     * ⚠ Driven THROUGH the Drawing rather than by calling `recomputeDimension`
     * directly, because the recompute runs in `derive` as the entity is stored:
     * **this is the path a drafter's nudge would actually take**, and my first
     * version called the function with the wrong arity and measured nothing.
     */
    const d = new Drawing("d1", "Drawing1");
    const line = makeLine(d.nextId(), pt(0, 0), pt(100, 0), d.activeLayer);
    d.add(line);
    const dim: Entity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("linear", pt(0, 0), pt(100, 0), pt(50, 20), {
        ref1: { entityId: line.id, gripIndex: 0 },
        ref2: { entityId: line.id, gripIndex: 1 },
      }),
    } as Entity;
    d.add(dim);

    // ⚠ Non-vacuity: the refs must have BOUND, or the revert below proves
    // nothing — an unbound dimension keeps its points because nothing owns them.
    const placed = d.get(dim.id) as unknown as { origin1: { x: number; y: number } };
    expect(placed.origin1.x, "the refs did not bind, so this measures nothing").toBeCloseTo(0, 9);

    // Nudge it as a grip would, and store it as a grip would.
    d.replace(translateEntity(d.get(dim.id) as Entity, 5, 5));
    const after = d.get(dim.id) as unknown as { origin1: { x: number; y: number } };
    expect(
      after.origin1.x,
      "the nudge SURVIVED a recompute — re-examine the dimension refusal",
    ).toBeCloseTo(0, 9);
  });
});

describe("a nudge is stored, read back, and applied where it is seen", () => {
  it("records and reads a per-scale delta", () => {
    const nudged = withScaleOffset(label(), 1, 3, -2);
    expect(scaleOffsetAt(nudged, 1)).toEqual({ dx: 3, dy: -2 });
    // ⚠ At another scale there is no nudge — that is the whole feature.
    expect(scaleOffsetAt(nudged, 0.5)).toBeNull();
  });

  it("⚠ a zero nudge is REMOVED, not stored as zeros", () => {
    // Absent already means "not nudged". Two spellings of one state is how a
    // drawing comes to disagree with itself about whether it has been edited.
    const nudged = withScaleOffset(label(), 1, 3, -2);
    const reset = withScaleOffset(nudged, 1, 0, 0);
    expect((reset as unknown as { scaleOffsets?: unknown[] }).scaleOffsets).toBeUndefined();
  });

  it("⚠ replacing a nudge does not accumulate entries", () => {
    let e = withScaleOffset(label(), 1, 3, -2);
    e = withScaleOffset(e, 1, 9, 9);
    expect((e as unknown as { scaleOffsets: unknown[] }).scaleOffsets).toHaveLength(1);
    expect(scaleOffsetAt(e, 1)).toEqual({ dx: 9, dy: 9 });
  });

  it("⚠⚠ `displayed` MOVES the entity — so screen, bounds, picking and PAPER follow", () => {
    /**
     * ⚠ `Drawing.displayed` is the seam §8.8's note names, and the spatial index
     * is built as `entityBounds(this.displayed(e))` while `plotSheet` calls it
     * too. **One line reaches all four.**
     */
    const d = new Drawing("d1", "Drawing1");
    d.annotationScale = 1;
    const shown = d.displayed(withScaleOffset(label(), 1, 3, -2));
    expect((shown as unknown as { at: { x: number; y: number } }).at).toEqual({ x: 13, y: 8 });
    // ⚠ And at a scale with no nudge it is where the drafter authored it.
    expect((d.displayed(withScaleOffset(label(), 0.5, 3, -2)) as unknown as {
      at: { x: number; y: number };
    }).at).toEqual({ x: 10, y: 10 });
  });

  it("⚠⚠ removing a SCALE removes its nudge — decided by the FILE", () => {
    /**
     * ⚠⚠ **The owner declined to rule and asked what the reference application does; the
     * format owner's prose does not say, and §20.4.71 does.** A context record's only
     * field is `H 340 Handle to scale (AcDbScale) object` — **one record names exactly
     * one scale, measured as 117 mleader contexts against 116 multileaders.** So
     * deleting the scale deletes its record.
     *
     * ⚠ Worth recording that the format disagreed with BOTH of us: the PM and I
     * would each have kept the nudge in case the scale came back.
     */
    const nudged = withScaleOffset(label(), 1, 3, -2);
    const gone = withoutScale(nudged, 1);
    expect(scalesOf(gone), "the scale did not actually go").not.toContain(1);
    expect((gone as unknown as { scaleOffsets?: unknown[] }).scaleOffsets).toBeUndefined();
  });

  it("⚠ removing a DIFFERENT scale leaves the nudge alone", () => {
    // The control. Without it, a `withoutScale` that dropped every offset
    // unconditionally would pass the test above.
    const nudged = withScaleOffset(label(), 1, 3, -2);
    expect(scaleOffsetAt(withoutScale(nudged, 0.5), 1)).toEqual({ dx: 3, dy: -2 });
  });

  it("⚠ a REFUSED removal keeps the nudge — the last scale cannot go", () => {
    // `withoutScale` refuses to empty the list, and that refusal must not take
    // the nudge with it on its way out.
    const one = withScaleOffset({ ...label(), scales: [1] } as Entity, 1, 3, -2);
    expect(scaleOffsetAt(withoutScale(one, 1), 1)).toEqual({ dx: 3, dy: -2 });
  });

  it("⚠ an entity that is not annotative ignores a nudge entirely", () => {
    // `scaleOffsets` is only meaningful with `annotative` set — `scaleOffsetAt`
    // reads the two together so no consumer has to remember that.
    const plain = makeText("t2", pt(10, 10), "X", 2.5, "0");
    expect(withScaleOffset(plain, 1, 3, 3)).toBe(plain);
    expect(scaleOffsetAt({ ...plain, scaleOffsets: [{ scale: 1, dx: 3, dy: 3 }] } as Entity, 1)).toBeNull();
  });
});
