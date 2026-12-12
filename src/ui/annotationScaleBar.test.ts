import { describe, expect, it } from "vitest";
import { scaleOptions } from "./StatusBar";
import { applyAnnotationScale } from "../commands/annotate/annotativeCommands";
import {
  PAPER_SIZES,
  STANDARD_SCALES,
  formatScale,
  scaleLabel,
  scaleSystemOf,
  scalesForSystem,
} from "../engine/scene/layout";
import { Drawing } from "../engine/scene/drawing";
import { makeLine, makeText, type Entity } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";

/**
 * §8.8's annotation scale, as a control on the STATUS bar.
 *
 * ⚠ **It was a read-only LABEL** on the properties bar, so the one piece of
 * drawing state there was the one you could not change — and it printed a
 * ROUNDED ratio, the same defect §14 gap 4's viewport list had on the same day.
 * Reported in use.
 *
 * ⛔ **MOVED to the status bar on 2026-09-11, not copied**, under the ruling
 * that the status bar sets the global for the drawing and for everything drawn
 * from then on, and properties can override it per entity. The drawing's scale is global, so it
 * belongs beside the current layer — the only other drawing state that strip
 * shows — and the per-entity `annotative` flag stays in the properties palette.
 *
 * ⚠ This file's import moved with it. **A test that keeps importing from the
 * file the thing left is how a move becomes a copy** — the old surface goes on
 * compiling because something still reaches into it.
 */

describe("what the dropdown offers", () => {
  it("offers the whole list, in the order the drafter's system asks for", () => {
    const opts = scaleOptions(1, "metric");
    expect(opts).toEqual(scalesForSystem("metric").map((s) => s.ratio));
    expect(opts).toHaveLength(STANDARD_SCALES.length);
  });

  it("⚠ folds in the drawing's OWN scale when it is not a standard one", () => {
    // `CANNOSCALE` takes anything `parseScale` understands, so a drafter can be
    // at 1:37. A select that dropped it would display some other scale — and the
    // next change would silently commit that lie.
    const odd = 1 / 37;
    const opts = scaleOptions(odd, "metric");
    expect(opts).toContain(odd);
    expect(opts).toHaveLength(STANDARD_SCALES.length + 1);
    // …and it is LABELLED as a ratio, because it has no imperial name.
    expect(scaleLabel(odd)).toBe("1:37");
    // ⚠ FIRST, not in sorted position. The list is grouped by system rather than
    // sorted overall now, so dropping a stray ratio into the middle of the
    // imperial block by size would put it where nobody would look. The drafter's
    // own choice belongs at the top.
    expect(opts[0]).toBe(odd);
  });

  it("⚠ leads with the drafter's OWN system, and keeps the other", () => {
    // Requested ordering. An imperial office scrolling past ten metric ratios to
    // reach quarter-inch scale is paying for a list that is mostly not theirs —
    // and the reverse is just as true.
    const imperial = scalesForSystem("imperial");
    const metric = scalesForSystem("metric");

    // Same scales, different order: nothing is dropped for either system.
    expect([...imperial].sort((a, b) => b.ratio - a.ratio)).toEqual(
      [...metric].sort((a, b) => b.ratio - a.ratio),
    );

    const firstImperialIn = (list: typeof imperial) => list.findIndex((s) => s.imperial);
    const firstMetricIn = (list: typeof imperial) => list.findIndex((s) => s.metric);
    expect(firstImperialIn(imperial)).toBeLessThan(firstMetricIn(imperial));
    expect(firstMetricIn(metric)).toBeLessThan(firstImperialIn(metric));
  });

  it("⚠ heads BOTH orders with the scales that belong to neither system", () => {
    // 2:1 is 2:1 in every office. Filing the enlargements into one camp would put
    // a detail scale halfway down the list for half the world.
    for (const system of ["imperial", "metric"] as const) {
      const list = scalesForSystem(system);
      expect(list[0].ratio).toBe(10);
      expect(list.slice(0, 4).map((s) => s.ratio)).toEqual([10, 5, 2, 1]);
      expect(list.slice(0, 4).every((s) => !s.imperial && !s.metric)).toBe(true);
    }
  });

  it("reads the system off the drawing's units", () => {
    expect(scaleSystemOf("inches")).toBe("imperial");
    expect(scaleSystemOf("feet")).toBe("imperial");
    expect(scaleSystemOf("millimeters")).toBe("metric");
    expect(scaleSystemOf("meters")).toBe("metric");
    // ⚠ Unitless reads as METRIC — a drawing with no feet in it wants the ratios,
    // which are the notation that presumes nothing.
    expect(scaleSystemOf("unitless")).toBe("metric");
  });

  it("does NOT duplicate a scale that is already listed", () => {
    expect(scaleOptions(1 / 50, "metric")).toHaveLength(STANDARD_SCALES.length);
  });

  it("⚠ carries the FULL imperial set, architectural and engineering", () => {
    // The first version had five architectural scales and no engineering ones, so
    // an imperial drafter had to type most of what they use. 3/4\", 3/8\" and
    // 3/16\" are as ordinary as 1/4\", and a site plan is drawn at 1\" = 20' or
    // at nothing.
    const ratios = STANDARD_SCALES.map((s) => s.ratio);
    for (const denom of [4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 384]) {
      expect(ratios, `architectural 1:${denom}`).toContain(1 / denom);
    }
    for (const denom of [120, 240, 360, 480, 600, 720, 1200]) {
      expect(ratios, `engineering 1:${denom}`).toContain(1 / denom);
    }
    // And the enlargements a detail needs.
    expect(ratios).toContain(2);
    expect(ratios).toContain(10);
  });

  it("⚠ labels an imperial scale in IMPERIAL and a metric one as a ratio", () => {
    // A deliberate decision: a chooser is the one place the other name is worth more —
    // an imperial drafter picks "quarter inch" and should not have to translate.
    expect(scaleLabel(1 / 48)).toBe("1/4\" = 1'-0\"");
    expect(scaleLabel(1 / 240)).toBe("1\" = 20'");
    // A metric scale keeps its ratio, which IS how a metric drafter writes it.
    expect(scaleLabel(1 / 50)).toBe("1:50");
    expect(scaleLabel(1 / 100)).toBe("1:100");
  });

  it("⚠ does NOT give a metric ratio an imperial name, though one exists", () => {
    // 1:2 is a metric reduction AND it is 6\" = 1'-0\", and 1:1 is full size. A
    // function deriving the name from the number would have to choose, and would
    // be wrong for half the offices using it — so the TABLE says, per entry.
    expect(scaleLabel(1 / 2)).toBe("1:2");
    expect(scaleLabel(1)).toBe("1:1");
    // While 1:4 — 3\" = 1'-0\", and no metric scale at all — does get one.
    expect(scaleLabel(1 / 4)).toBe("3\" = 1'-0\"");
  });

  it("falls back to the ratio for a scale that is not in the table at all", () => {
    expect(scaleLabel(1 / 37)).toBe("1:37");
    expect(scaleLabel(1 / 8.3333)).toContain(":");
  });

  it("⚠ matches the NUMBER, so a near-miss is not called quarter-inch scale", () => {
    // A scale of 1/47.99999999 formats as "1:48" — `formatScale` rounds a
    // denominator within a millionth — but it is NOT 1/48, and a drafter told
    // they are at 1/4" = 1'-0" when they are a hair off would find out from a
    // print that does not measure. The same class of lie as the rounded ratio
    // this control was fixed for; matching on the formatted string would
    // reintroduce it.
    const nearly = 1 / 47.99999999;
    expect(scaleLabel(nearly)).not.toContain('1/4"');
    // The vacuity guard: it really does format as though it were 1:48.
    expect(formatScale(nearly)).toBe("1:48");
  });

  it("prints through `formatScale`, not a rounded ratio", () => {
    // The label used to read `1:{Math.round(1 / scale)}`, which turns 1:8.3333
    // into "1:8" — the same defect the plot preview's viewport list had.
    expect(formatScale(1 / 8.3333)).toContain(".");
  });
});

describe("what choosing one DOES", () => {
  /**
   * ⚠ **`annotative: true` AND a scale list**, and both are needed.
   *
   * `withScale` no-ops on an entity whose `scalesOf` is null, and that is null
   * unless the flag is set — so a fixture that only called `withScale` was not
   * annotative at all and every ANNOAUTOSCALE assertion below passed vacuously.
   * An entity with the flag and NO list already supports every scale (§8.8), so
   * it needs a list with something else in it to have anything to add to.
   */
  const annotativeText = (d: Drawing): Entity => {
    const base = makeText(d.nextId(), pt(0, 0), "L1", 2.5, d.activeLayer);
    const t: Entity = { ...base, annotative: true, scales: [1] };
    d.add(t);
    return t;
  };

  it("sets the drawing's scale and says so", () => {
    const d = new Drawing("d1", "D");
    const lines = applyAnnotationScale(d, 1 / 50, () => {});
    expect(d.annotationScale).toBe(1 / 50);
    expect(lines[0]).toContain("1:50");
  });

  it("⚠ runs ANNOAUTOSCALE, which is the half a plain setter would skip", () => {
    // The whole reason the control goes through this function. Setting the field
    // is one line; the drafter would discover the missing half weeks later, from
    // a viewport that had quietly stopped showing a label.
    const d = new Drawing("d2", "D");
    d.annoAutoScale = true;
    const t = annotativeText(d);
    d.setSelection([t.id]);

    const committed: { before: Entity[]; after: Entity[]; label: string }[] = [];
    const lines = applyAnnotationScale(d, 1 / 50, (before, after, label) =>
      committed.push({ before, after, label }),
    );

    expect(committed).toHaveLength(1);
    expect(committed[0].before).toEqual([t]);
    expect(committed[0].label).toMatch(/Annotative/i);
    expect(lines.join(" ")).toContain("ANNOAUTOSCALE");
  });

  it("commits NOTHING when ANNOAUTOSCALE is off", () => {
    const d = new Drawing("d3", "D");
    d.annoAutoScale = false;
    const t = annotativeText(d);
    d.setSelection([t.id]);
    const committed: unknown[] = [];
    applyAnnotationScale(d, 1 / 50, () => committed.push(1));
    expect(committed).toEqual([]);
    // …but the scale still changed, or this passes for the wrong reason.
    expect(d.annotationScale).toBe(1 / 50);
  });

  it("⚠ commits nothing when the object already supports that scale", () => {
    // "Pressing Enter through CANNOSCALE twice must not cost two undos" — the
    // same rule, reached from the dropdown.
    const d = new Drawing("d4", "D");
    d.annoAutoScale = true;
    const t = annotativeText(d);
    d.setSelection([t.id]);
    const committed: unknown[] = [];
    applyAnnotationScale(d, 1, () => committed.push(1));
    expect(committed).toEqual([]);
  });

  it("counts the ANNOTATIVE objects it resized, not every object", () => {
    // ⚠ The plain line is the whole test. With only annotative objects in the
    // drawing, "count the annotative ones" and "count them all" are the same
    // number and a mutation dropping the filter survives — which it did.
    const d = new Drawing("d5", "D");
    annotativeText(d);
    annotativeText(d);
    d.add(makeLine(d.nextId(), pt(0, 0), pt(5, 5), d.activeLayer));
    const lines = applyAnnotationScale(d, 1 / 20, () => {});
    // ⚠ Reworded 2026-08-26: `object(s)` was the parenthesised-`s` dodge,
    // which does not survive translation. `tPlural` chooses now, and the
    // CLAIM — that it counts the ANNOTATIVE objects, not every object — is
    // unchanged, which is the point of leaving the case here.
    expect(lines[0]).toContain("2 annotative objects resized");
  });

  it("⚠ counts the annotative objects on EVERY sheet, as the setter resizes them", () => {
    // `all()` is the tab on screen; from an empty sheet it said nothing resized.
    const d = new Drawing("d6", "D");
    annotativeText(d);
    annotativeText(d);
    const sheet = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(sheet.id);
    annotativeText(d);
    const lines = applyAnnotationScale(d, 1 / 20, () => {});
    expect(lines[0]).toContain("3 annotative objects resized");
  });
});
