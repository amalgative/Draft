import { describe, expect, test } from "vitest";
import { applyGripMode, type GripEditState } from "./gripMode";
import { gripRoles } from "./gripEdit";
import { Drawing } from "../scene/drawing";
import { gripPoints, makeText, type Entity } from "../scene/entity";
import { makeTable } from "../../commands/draw/tableCommands";
import { pt } from "./vec";

/**
 * ⚠⚠ **A GRIP DROP IS MEASURED IN DISPLAY SPACE AND THE ENTITY IS AUTHORED.**
 *
 * The drafter points at what the renderer painted — `drawing.displayed(e)` —
 * and `applyGripMode` was handed the stored entity. For almost every type the
 * gap does not matter, and only one type makes it matter:
 *
 * ```
 * text       atScale changes `height`             its only grip is `at`  ✓
 * blockref   atScale changes `scale`              its only grip is `at`  ✓
 * dimension  atScale returns it untouched                                ✓
 * hatch      gripRoles returns []                                        ✓
 * table      atScale scales colWidths/rowHeights  ⛔ ITS GRIPS MOVE
 * ```
 *
 * ⚠ Found while building §8.8's per-scale nudge and fixed separately, because it
 * is a live defect reachable by any drafter with an annotative table — nothing
 * to do with annotative positions.
 */

/**
 * ⚠⚠ **0.3, not the default 2, and the number is the whole of the fixture.**
 *
 * The scale round trip multiplies by `annotationFactor(scale)` and then by
 * `annotationFactor(1 / scale)`. At 1:3 that is `× 3` then `× (1/3)`, and it is
 * **exact for 2 and for 2.7 and NOT exact for 0.3**, which comes back as
 * `0.29999999999999993`.
 *
 * ⚠ Two fixtures failed to show the defect before this one did. The first used
 * the default width of 2 at 1:2, where the arithmetic is exact in binary. The
 * second used 2.7 and reasoned about `× 3 ÷ 3` — but the code multiplies twice
 * and **multiplying by 1/3 rounds differently from dividing by 3**, so 2.7 also
 * survived. The value here was found by searching the pair space, not chosen.
 */
const annoTable = (d: Drawing): Entity => {
  const t = makeTable(d.nextId(), pt(0, 0), 2, 2, d.activeLayer, { colWidth: 0.3, rowHeight: 0.3 });
  return { ...t, annotative: true, scales: [1, 0.5] } as Entity;
};

/** The result, with the null the caller must handle already ruled out. */
const edited = (e: Entity, s: GripEditState, to: { x: number; y: number }, scale: number): Entity => {
  const out = applyGripMode(e, s, to, undefined, scale);
  expect(out, "the gesture was refused, so nothing downstream measures anything").not.toBeNull();
  return out as Entity;
};

const widths = (e: Entity | null): number[] =>
  (e as unknown as { colWidths: number[] } | null)?.colWidths ?? [];

const stretch = (index: number, base: { x: number; y: number }): GripEditState =>
  ({ indices: [index], mode: "stretch", base, dragging: true, targets: [] }) as unknown as GripEditState;

describe("⚠⚠ a column edge lands where it was dropped", () => {
  test("on an annotative table at 1:2 — the case that was doubling", () => {
    /**
     * ⚠ The numbers are the measured ones, not invented: authored widths of 2
     * draw 4 wide at 1:2. Grabbing the edge at x=4 and dropping at x=9 set the
     * AUTHORED width to 9, which drew **18** — twice the distance dragged.
     */
    const d = new Drawing("d1", "D");
    d.annotationScale = 0.5;
    const e = annoTable(d);
    const i = gripRoles(e).indexOf("columnEdge");
    expect(i, "no columnEdge grip, so this measures nothing").toBeGreaterThan(-1);

    const shownBefore = widths(d.displayed(e));
    expect(shownBefore[0], "the fixture does not scale, so it cannot show the defect").toBe(
      widths(e)[0] * 2,
    );
    const grip = gripPoints(d.displayed(e))[i];
    const out = edited(e, stretch(i, grip), { x: grip.x + 5, y: grip.y }, 0.5);

    // ⚠⚠ Asserted on what is DRAWN, which is what the drafter can check.
    expect(
      widths(d.displayed(out))[0],
      "the column did not land where it was dropped",
    ).toBeCloseTo(shownBefore[0] + 5, 9);
    // And the authored number is the drawn one unscaled — half of it.
    expect(widths(out)[0]).toBeCloseTo((shownBefore[0] + 5) / 2, 9);
  });

  test("⚠ the OTHER column is untouched — a scale round trip must not disturb it", () => {
    // The round trip multiplies and divides every width. A column the drafter
    // did not drag must come back byte-identical, not merely close.
    const d = new Drawing("d1", "D");
    d.annotationScale = 0.5;
    const e = annoTable(d);
    const i = gripRoles(e).indexOf("columnEdge");
    const grip = gripPoints(d.displayed(e))[i];
    const out = edited(e, stretch(i, grip), { x: grip.x + 5, y: grip.y }, 0.5);
    expect(widths(out)[1]).toBe(widths(e)[1]);
  });

  test("⚠⚠ an untouched column comes back EXACT at a scale that is not a power of two", () => {
    /**
     * ⚠⚠ **The round trip multiplies and divides EVERY width**, including ones
     * the drafter never dragged. At 1:2 that is exact in binary and proves
     * nothing; at 1:3 it is the real question.
     *
     * ⚠ `toBe` rather than `toBeCloseTo`, because this value ought to be
     * untouched and a tolerance here is a decision not to see a drift that
     * accumulates one drag at a time — the drawing slowly stops agreeing with
     * the number a drafter typed into the property panel.
     */
    const d = new Drawing("d1", "D");
    d.annotationScale = 1 / 3;
    const e = annoTable(d);
    const i = gripRoles(e).indexOf("columnEdge");
    const grip = gripPoints(d.displayed(e))[i];
    const out = edited(e, stretch(i, grip), { x: grip.x + 5, y: grip.y }, 1 / 3);
    expect(widths(out)[1], "an untouched column drifted through the scale round trip").toBe(
      widths(e)[1],
    );
    // ⚠ And the ROW heights, which this gesture never touched at all — the
    // other half of the same guard, and the half a column drag is blind to
    // unless it is asked for by name.
    const rows = (x: Entity): number[] => (x as unknown as { rowHeights: number[] }).rowHeights;
    expect(rows(out), "an untouched row drifted through the scale round trip").toEqual(rows(e));
    // ⚠ And the dragged one still lands where it was dropped at this scale too.
    expect(widths(d.displayed(out))[0]).toBeCloseTo(widths(d.displayed(e))[0] + 5, 9);
  });

  test("⚠⚠ a NON-annotative table is unchanged — the control", () => {
    /**
     * The control that says the fix is about the scale and not about tables.
     * Both forms are the same object here, so the drop needs no mapping and the
     * result must be exactly what it was before this change existed.
     */
    const d = new Drawing("d1", "D");
    d.annotationScale = 0.5;
    const plain = makeTable(d.nextId(), pt(0, 0), 2, 2, d.activeLayer) as Entity;
    const i = gripRoles(plain).indexOf("columnEdge");
    const grip = gripPoints(plain)[i];
    const to = { x: grip.x + 5, y: grip.y };
    expect(widths(applyGripMode(plain, stretch(i, grip), to, undefined, 0.5))).toEqual(
      widths(applyGripMode(plain, stretch(i, grip), to)),
    );
  });

  test("⚠ an annotative TEXT is unchanged — its position never scaled", () => {
    // The reason the fix is not "run every gesture on the displayed entity":
    // a text's grip is a position, and mapping its drop would divide the
    // distance the drafter moved it.
    const d = new Drawing("d1", "D");
    d.annotationScale = 0.5;
    const e = {
      ...makeText(d.nextId(), pt(10, 10), "ROOM 204", 2.5, d.activeLayer),
      annotative: true,
      scales: [1, 0.5],
    } as Entity;
    const out = edited(e, stretch(0, pt(10, 10)), pt(13, 8), 0.5);
    expect((out as unknown as { at: { x: number; y: number } }).at).toEqual({ x: 13, y: 8 });
  });

  test("⚠⚠ and a text's CONTENT survives — the trap in the general fix", () => {
    /**
     * ⚠ `Drawing.displayed` also applies `asAuthored`, which substitutes a
     * text's TAG for its content. A gesture round-tripped through the displayed
     * form would write the tag back as the content and **destroy what the
     * drafter typed**. `atScale` alone is exactly invertible; `displayed` is
     * not, and this is why the fix scales rather than displays.
     */
    const d = new Drawing("d1", "D");
    d.annotationScale = 0.5;
    const e = {
      ...makeText(d.nextId(), pt(10, 10), "Ground floor", 2.5, d.activeLayer),
      tag: "ROOM_NAME",
      annotative: true,
      scales: [1, 0.5],
    } as Entity;
    const out = edited(e, stretch(0, pt(10, 10)), pt(13, 8), 0.5);
    expect(
      (out as unknown as { content: string }).content,
      "the gesture wrote the TAG back as the text's content",
    ).toBe("Ground floor");
  });
});
