import { describe, expect, it } from "vitest";

/**
 * ⚠⚠ **Nobody may hard-code the linetype scale on the way to paper.**
 *
 * §7.2's LTSCALE is the DRAWING's (`Drawing.ltscale`). The plotter had it wired
 * as the literal `1` at every call site, so the screen honoured it and the plot
 * never did — a drafter who set a scale that made their hidden edges read on
 * screen plotted a sheet where they did not, in the one module this project
 * cites for why two surfaces share a walk.
 *
 * ⚠ **The fix missed a site, which is why this exists rather than a comment.**
 * Two of the three calls were changed and §9's directed-viewport branch was not
 * — it emits its own projected linework instead of going through
 * `plotEntities`, so it did not look like a caller. The result was one sheet
 * whose plan viewport plotted dashed and whose elevation plotted solid.
 *
 * ⚠ **Source-scanned rather than driven**, for the reason `portable.test.ts` is:
 * the property is "no call site anywhere does this", and a test that plotted one
 * sheet would prove it about that sheet. Read with `import.meta.glob(?raw)`
 * because `tsconfig.json` has no `@types/node`, so `node:fs` fails `tsc` while
 * passing vitest.
 */
const SOURCES = import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;

/** Every `dashArrayFor(...)` call in the plot pipeline, with its arguments. */
function dashCalls(): { file: string; call: string }[] {
  const out: { file: string; call: string }[] = [];
  for (const [file, text] of Object.entries(SOURCES)) {
    if (file.includes(".test.")) continue;
    for (const m of text.matchAll(/dashArrayFor\(([^)]*)\)/g)) {
      out.push({ file, call: m[1]!.replace(/\s+/g, " ").trim() });
    }
  }
  return out;
}

describe("the plotter's linetype scale (spec.md §7.2)", () => {
  it("⚠ the sweep is reading something — otherwise it passes by finding nothing", () => {
    // The vacuity guard every sweep in this repo has needed at least once. If
    // `dashArrayFor` is renamed or the plotter stops calling it, this fails
    // loudly rather than the assertions below passing over an empty list.
    expect(dashCalls().length, "no dashArrayFor calls found in the plot pipeline").toBeGreaterThan(
      0,
    );
  });

  it("⚠⚠ takes the scale from the DRAWING at every call site", () => {
    const hardCoded = dashCalls().filter((c) => {
      // The second argument is the scale factor: pattern, scale, unitsPerWorld.
      const scale = c.call.split(",")[1]?.trim() ?? "";
      return !scale.includes("ltscale");
    });
    expect(
      hardCoded.map((c) => `${c.file}: dashArrayFor(${c.call})`),
      "a plot call site is not reading the drawing's LTSCALE — the screen honours " +
        "it, so this line plots a linetype the drafter is not looking at",
    ).toEqual([]);
  });
});
