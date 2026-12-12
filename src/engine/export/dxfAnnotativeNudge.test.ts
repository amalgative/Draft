import { describe, expect, test } from "vitest";
import { exportDxf } from "./dxf";
import { Drawing } from "../scene/drawing";
import { makeText } from "../scene/entity";
import { withScaleOffset } from "../scene/annotative";
import { pt } from "../geometry/vec";

/**
 * ⚠⚠ **A NUDGE IS NOT WRITTEN TO DXF, AND THIS FILE PINS THAT IT IS NOT.**
 *
 * §8.8's per-scale position is applied at `Drawing.displayed`. The renderer
 * (`entityRenderer.ts:690`) and the plotter (`plotSheet.ts:373,554`) both go
 * through it; **this exporter does not**, measured. So a label a drafter moved
 * clear of a wall at one scale goes out at the point it was authored.
 *
 * ⚠ Pinned as the KNOWN-WRONG value with a message saying what its own failure
 * means, rather than left as a comment: if someone later teaches the writer to
 * carry the offset, this test fails and says so, instead of a §13.2 sentence
 * quietly outliving the loss it describes — which is a mistake this repo has
 * already made once, with `step.lost.exactSurfaces`.
 */

const nudgedLabel = (): Drawing => {
  const d = new Drawing("d1", "D");
  d.annotationScale = 1;
  const label = makeText(d.nextId(), pt(10, 10), "ROOM 204", 2.5, d.activeLayer);
  d.add(withScaleOffset({ ...label, annotative: true, scales: [1, 0.5] }, 1, 3, -2));
  return d;
};

describe("§13.2: the DXF writer says that per-scale positions are dropped", () => {
  test("⚠⚠ the sentence fires when a nudge exists", () => {
    const { report } = exportDxf(nudgedLabel());
    expect(
      report.degraded.some((m) => /per-scale/i.test(m)),
      "a nudge was dropped and nothing said so",
    ).toBe(true);
  });

  test("⚠ and stays silent when none does — the control", () => {
    // The rule this whole report follows: a warning that fires on every export
    // is one a drafter learns to ignore. Without this, a sentence added
    // unconditionally would pass the test above.
    const d = new Drawing("d1", "D");
    const label = makeText(d.nextId(), pt(10, 10), "ROOM 204", 2.5, d.activeLayer);
    d.add({ ...label, annotative: true, scales: [1, 0.5] });
    expect(exportDxf(d).report.degraded.some((m) => /per-scale/i.test(m))).toBe(false);
  });

  test("⚠⚠ PINNED: the text really does go out at its AUTHORED point", () => {
    /**
     * ⚠ The sentence is only honest if the loss is real. This asserts the
     * exported coordinate is 10 — the authored point — and NOT 13, where the
     * drafter left it on screen.
     *
     * **If this fails because the writer learned to carry the offset, delete the
     * §13.2 sentence in the same change.** A loss reported after it stops
     * happening is worse than one never reported: it teaches drafters to
     * distrust the channel.
     */
    const { text } = exportDxf(nudgedLabel());
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    const i = lines.indexOf("TEXT");
    expect(i, "no TEXT record was written, so this measures nothing").toBeGreaterThan(-1);
    const x = lines.slice(i, i + 40);
    const at = x.indexOf("10");
    expect(at, "no group 10 near the TEXT record").toBeGreaterThan(-1);
    expect(
      Number(x[at + 1]),
      "the writer now carries the nudge — remove the §13.2 sentence with this",
    ).toBeCloseTo(10, 6);
  });
});
