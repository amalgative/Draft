import { describe, expect, test } from "vitest";
import { classifyGripEdit, type GripEditState } from "./gripMode";
import { Drawing } from "../scene/drawing";
import { makeText, type Entity } from "../scene/entity";
import { makeTable } from "../../commands/draw/tableCommands";
import { scaleOffsetAt } from "../scene/annotative";
import { gripRoles } from "./gripEdit";
import { translateEntity } from "./transform";
import { pt } from "./vec";

/**
 * ⚠⚠ **THE ONLY DOOR THROUGH WHICH A PER-SCALE NUDGE CAN BE AUTHORED.**
 *
 * The format owner's rule is the design: *"you can only modify the representation that
 * matches the current annotation scale with grip editing. Standard editing
 * commands, such as MOVE and SCALE, cannot be used to modify representations of
 * an annotative object."*
 *
 * ⚠ So the question this file answers is **not** "does an offset get stored" —
 * `scaleOffset.test.ts` covers that — but **which gestures are a nudge at all**.
 * Getting that wrong in either direction is bad in a different way: a gesture
 * wrongly read as a nudge moves a label at one scale when the drafter meant all
 * of them, and one wrongly read as a move does the reverse.
 */

const state = (mode: GripEditState["mode"], indices: number[], base = pt(10, 10)): GripEditState =>
  ({ indices, mode, base, dragging: true, targets: [] }) as unknown as GripEditState;

const annoText = (d: Drawing): Entity =>
  ({
    ...makeText(d.nextId(), pt(10, 10), "ROOM 204", 2.5, d.activeLayer),
    annotative: true,
    scales: [1, 0.5],
  }) as Entity;

const classify = (d: Drawing, e: Entity, moved: Entity, s: GripEditState) =>
  classifyGripEdit(e, d.displayed(e), d.displayed(moved), s, d.annotationScale);

describe("⚠⚠ which gestures become a nudge", () => {
  test("a MOVE of an annotative text does", () => {
    const d = new Drawing("d1", "D");
    const e = annoText(d);
    const out = classify(d, e, translateEntity(e, 3, -2), state("move", [0]));
    expect(out.kind).toBe("nudge");
    if (out.kind !== "nudge") return;
    expect(scaleOffsetAt(out.entity, 1)).toEqual({ dx: 3, dy: -2 });
    // ⚠⚠ And the AUTHORED point did not move. That is the whole feature: the
    // other scale still draws it where the drafter first put it.
    expect((out.entity as unknown as { at: { x: number } }).at.x).toBe(10);
  });

  test("⚠ a single-grip STRETCH of a text does too — its only grip IS its position", () => {
    // gripEdit's own words: "the only grip moves the insertion point, so a
    // stretch IS a move". A drafter dragging a label's one grip has not asked
    // for something different from Move.
    const d = new Drawing("d1", "D");
    const e = annoText(d);
    const out = classify(d, e, translateEntity(e, 3, -2), state("stretch", [0]));
    expect(out.kind).toBe("nudge");
  });

  test("⚠⚠ ROTATE does NOT — an offset is a position and has nowhere to put an angle", () => {
    const d = new Drawing("d1", "D");
    const e = annoText(d);
    const out = classify(d, e, translateEntity(e, 3, -2), state("rotate", [0]));
    expect(out.kind, "a rotation was stored as a position").toBe("plain");
  });

  test("⚠⚠ a TABLE's column-edge grip does NOT — a width is not a position", () => {
    /**
     * ⚠ The case that makes `isWholeObjectMove` earn its name. A table has
     * several grips and only one of them moves it; the rest resize it, and a
     * resize silently reinterpreted as a per-scale nudge would change the
     * table's shape at every scale while appearing to move it at one.
     */
    const d = new Drawing("d1", "D");
    const t0 = makeTable(d.nextId(), pt(10, 10), 2, 2, d.activeLayer);
    const e = { ...t0, annotative: true, scales: [1, 0.5] } as Entity;
    /**
     * ⚠ **Index 2 must really BE a boundary handle**, or this test passes
     * because the index is out of range and proves nothing about widths. Named
     * rather than assumed — a fixture that cannot distinguish the two answers is
     * the way a guard passes forever while watching nothing.
     */
    const roles = gripRoles(e);
    expect(roles.length, "the table has too few grips for index 2 to mean anything").toBeGreaterThan(2);
    expect(roles[2], "index 2 is not a boundary handle, so this tests the wrong thing").not.toBe(
      "through",
    );
    const out = classify(d, e, translateEntity(e, 3, -2), state("stretch", [2]));
    expect(out.kind, "a column drag was stored as a nudge").toBe("plain");
    // ⚠ The control: index 0 on the same table IS a move, so the test above is
    // about the INDEX and not about tables being excluded outright.
    expect(classify(d, e, translateEntity(e, 3, -2), state("stretch", [0])).kind).toBe("nudge");
  });

  test("⚠ a text that is not annotative is plain, whatever the gesture", () => {
    const d = new Drawing("d1", "D");
    const e = makeText(d.nextId(), pt(10, 10), "X", 2.5, d.activeLayer) as Entity;
    expect(classify(d, e, translateEntity(e, 3, -2), state("move", [0])).kind).toBe("plain");
  });

  test("⚠⚠ at a scale the object does not carry, it is plain", () => {
    // Nudging at a scale the object is not shown at would store a position for
    // a representation that does not exist.
    const d = new Drawing("d1", "D");
    d.annotationScale = 4;
    const e = annoText(d);
    expect(classify(d, e, translateEntity(e, 3, -2), state("move", [0])).kind).toBe("plain");
  });
});

describe("⚠⚠ the refusals, and what they are refusing", () => {
  test("an annotative DIMENSION moved by a grip is refused, and still moves", () => {
    /**
     * ⚠ `refused` rather than `plain`: the edit goes through as an ordinary
     * whole-object move — the caller uses its own result — and the drafter is
     * TOLD it applied to every scale. Blocking the move would be worse than
     * doing it: they would be left with no way to place the dimension at all.
     */
    const d = new Drawing("d1", "D");
    const line = d.nextId();
    const dim = {
      ...(makeText(d.nextId(), pt(10, 10), "x", 2.5, d.activeLayer) as Entity),
      type: "dimension",
      annotative: true,
      scales: [1, 0.5],
      origin1: pt(0, 0),
      origin2: pt(100, 0),
      linePoint: pt(50, 20),
      measurement: 100,
      kind: "linear",
      id: line,
    } as unknown as Entity;
    const out = classifyGripEdit(dim, dim, translateEntity(dim, 3, -2), state("move", [0]), 1);
    expect(out.kind).toBe("refused");
    if (out.kind !== "refused") return;
    expect(out.key).toBe("annotative.refuse.dimensionNudge");
  });

  test("⚠⚠ but NOT for a gesture that was never going to be a nudge", () => {
    // A drafter rotating a dimension is not reaching for a per-scale position,
    // and a sentence explaining a feature they did not ask for is noise. This
    // is what stops the refusal from firing on every annotative edit.
    const d = new Drawing("d1", "D");
    const dim = {
      ...(makeText(d.nextId(), pt(10, 10), "x", 2.5, d.activeLayer) as Entity),
      type: "dimension",
      annotative: true,
      scales: [1, 0.5],
      origin1: pt(0, 0),
      origin2: pt(100, 0),
      linePoint: pt(50, 20),
      measurement: 100,
      kind: "linear",
    } as unknown as Entity;
    expect(classifyGripEdit(dim, dim, dim, state("rotate", [0]), 1).kind).toBe("plain");
  });
});
