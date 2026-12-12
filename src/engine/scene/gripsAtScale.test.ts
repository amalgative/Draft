import { describe, expect, test } from "vitest";
import { Drawing } from "./drawing";
import { gripPoints, type Entity } from "./entity";
import { makeTable } from "../../commands/draw/tableCommands";
import { pt } from "../geometry/vec";

/**
 * ⚠⚠ **DO THE GRIPS A DRAFTER SEES SIT WHERE THE GRIP CODE THINKS THEY DO?**
 *
 * `DrawingView.tsx` reads grips through two different entities:
 *
 * ```
 * entityRenderer 1278  drawing.displayed(source)   painted → DISPLAYED
 * DrawingView    828   drawing.displayed(source)   picked  → DISPLAYED
 * DrawingView    1167  drawing.get(g.entityId)     base    → AUTHORED  ⛔ was
 * ```
 *
 * ⚠⚠ **Two of the three agreed and the third was the base**, which is what every
 * relative gesture measures from — move, rotate, scale, mirror and a multi-grip
 * stretch. So a drafter grabbed a grip they could see and the gesture measured
 * from somewhere they had never clicked.
 *
 * ⚠ For most entities the two forms are the same object and the split was
 * invisible. This file is the case that makes them differ, and it is here to
 * keep the reason for the fix measurable rather than argued.
 */

const table = (d: Drawing, annotative: boolean): Entity => {
  const t = makeTable(d.nextId(), pt(0, 0), 2, 2, d.activeLayer);
  return (annotative ? { ...t, annotative: true, scales: [1, 0.5] } : t) as Entity;
};

describe("the two grip readers", () => {
  test("agree for an entity that is not annotative — the control", () => {
    const d = new Drawing("d1", "D");
    d.annotationScale = 0.5;
    const e = table(d, false);
    d.add(e);
    const stored = d.get(e.id) as Entity;
    expect(gripPoints(d.displayed(stored))).toEqual(gripPoints(stored));
  });

  test("⚠⚠ DISAGREE for an annotative TABLE, because atScale scales its widths", () => {
    /**
     * ⚠ `atScale`'s table case multiplies `colWidths` and `rowHeights`, so the
     * boundary grips move. The insertion grip does not — only the ones derived
     * from the scaled numbers.
     *
     * **If this test ever fails because the two agree, the split at 828/1167 has
     * stopped mattering and the note there can go.** Until then it is a real
     * difference between what is picked and what is measured from.
     */
    const d = new Drawing("d1", "D");
    d.annotationScale = 0.5;
    const e = table(d, true);
    d.add(e);
    const stored = d.get(e.id) as Entity;
    const shown = gripPoints(d.displayed(stored));
    const authored = gripPoints(stored);
    expect(shown.length, "no grips at all, so this measures nothing").toBeGreaterThan(1);
    expect(shown.length).toBe(authored.length);
    const apart = shown
      .map((p, i) => Math.hypot(p.x - authored[i].x, p.y - authored[i].y))
      .filter((n) => n > 1e-9);
    expect(
      apart.length,
      "the two forms agreed, so the base fix at DrawingView 1167 no longer has a case",
    ).toBeGreaterThan(0);
    // Named rather than merely counted, so the size of the error is on the record.
    expect(Math.max(...apart)).toBeGreaterThan(1);
  });
});
