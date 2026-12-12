import type { Drawing } from "../../scene/drawing";
import type { PlotContext } from "../plotGeometry";

/**
 * A COMPLETE `PlotContext` for tests, built from the type rather than typed out.
 *
 * ⚠⚠ **Because four hand-built fixtures were wrong by a field in a single
 * session, and the compiler caught only two of them.** A `PlotContext` written as
 * a literal was missing `tolerance` — `tsc` said so, and it broke the shared
 * checkout's gate for three sessions until it was noticed. A `DimStyle` written
 * the same way was missing `textGap`, which compiled clean and instead produced
 * `landingEnd.x + sign * undefined`: **NaN in the leader's text anchor, at
 * 120/120**, which read as a precision defect at exactly the scale one was being
 * hunted. The silent half is the dangerous half.
 *
 * ⚠ The diagnostic that untangled it is worth more than this helper: **a uniform
 * failure is a missing field; a precision defect arrives as a fraction.** 120 of
 * 120 is a shape nothing about floating point produces.
 *
 * ⚠ **A builder, on `makeBlockRefFields`' model** — every required field supplied
 * here, so a caller states only what its case is about, and adding a required
 * field to `PlotContext` fails HERE once rather than in every test that built one
 * by hand. Only two files hand-built one when this was written; the value is not
 * the duplication saved but that neither can be short by a field again.
 *
 * ⚠ `DimStyle` needs no equivalent — `defaultDimStyles()` already is one, and 21
 * test files use it. The failure there was not a missing builder but my not
 * reaching for the one that existed.
 */
export function testPlotContext(
  drawing: Drawing,
  over: Partial<PlotContext> = {},
): PlotContext {
  return {
    color: "#123456",
    lineweight: 0.25,
    dashes: [],
    blocks: (id) => drawing.block(id),
    patternOf: (name) => drawing.patternDefinition(name),
    patternUnitScale: drawing.patternUnitScale,
    dimStyle: (id) => drawing.dimStyle(id),
    textStyle: (id) => drawing.textStyle(id),
    tableStyle: (id) => drawing.tableStyle(id),
    formatMeasurement: (v) => String(v),
    tolerance: 0.001,
    ...over,
  };
}
