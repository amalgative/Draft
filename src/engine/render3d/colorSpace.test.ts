import { describe, expect, it } from "vitest";
import { srgbToLinearInPlace } from "./colorSpace";
import { rgbOf } from "./wireframe";

/**
 * Colour at the WebGL boundary (spec.md §16.7).
 *
 * ⚠ **EVERY COLOUR IN THE 3D PANE WAS DRAWN PALE.** three.js takes a
 * vertex-colour buffer to be in the linear working space already and converts it
 * upward on output, so an entity's `#8c4444` reached the screen as roughly
 * `#c58c8c` while the same entity in the 2D pane — drawn through a canvas 2D
 * context, which does no such conversion — came out `#8c4444`. One drawing, two
 * colours, depending which pane you looked at it in.
 */
describe("srgbToLinearInPlace", () => {
  it("DARKENS a mid tone, which is what makes the drawn colour the authored one", () => {
    const c = srgbToLinearInPlace(new Float32Array([0.5]));
    expect(c[0]).toBeLessThan(0.5);
    expect(c[0]).toBeCloseTo(0.2140, 3);
  });

  it("leaves the endpoints alone, so black stays black and white stays white", () => {
    // ⚠ The fixed points are what make this a colour-space conversion rather
    // than a brightness change: if either moved, every drawing would shift.
    const c = srgbToLinearInPlace(new Float32Array([0, 1]));
    expect(c[0]).toBe(0);
    expect(c[1]).toBeCloseTo(1, 9);
  });

  it("⚠ uses the LINEAR TOE near black, where grid tokens actually live", () => {
    // The near-black end is exactly where these colours sit, and it is where a
    // 2.2-gamma approximation and the real transfer function disagree most.
    // 0.04 is below the 0.04045 breakpoint, so it must divide by 12.92.
    const c = srgbToLinearInPlace(new Float32Array([0.04]));
    expect(c[0]).toBeCloseTo(0.04 / 12.92, 9);
    expect(c[0]).not.toBeCloseTo(Math.pow(0.04, 2.2), 5);
  });

  it("⚠ uses the POWER CURVE just above the breakpoint, not the toe", () => {
    // A mutation moving the breakpoint from 0.04045 up to 0.2 survived every
    // other test here: the probes sat BELOW it and well ABOVE it, and never in
    // the band between, where the two branches actually disagree. ⚠ **When a
    // function is piecewise, one of the cases must land in each piece — and the
    // interesting probe is the widest gap between them, not the join.**
    //
    // Right at the breakpoint the two branches agree to within 2% by
    // construction, so 0.15 is the probe: the toe gives 0.0116 and the real
    // curve 0.0196, which is a 69% error and a visibly wrong dark grey.
    const c = srgbToLinearInPlace(new Float32Array([0.15]))[0];
    // ⚠ Precision 8, not 9: the buffer is a `Float32Array`, so the value is
    // rounded to single precision on the way in and out. Nine decimal places is
    // tighter than the storage and the test would be asserting the float format
    // rather than the formula.
    expect(c).toBeCloseTo(Math.pow((0.15 + 0.055) / 1.055, 2.4), 8);
    expect(c).not.toBeCloseTo(0.15 / 12.92, 4);
  });

  it("is MONOTONIC, so no two distinct colours collapse into one", () => {
    const xs = [0, 0.02, 0.04, 0.05, 0.2, 0.5, 0.8, 1];
    const ys = [...srgbToLinearInPlace(Float32Array.from(xs))];
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThan(ys[i - 1]);
  });

  it("is CONTINUOUS across the breakpoint, so the toe does not step", () => {
    // The two halves of the function meet at 0.04045. A transcription slip in
    // either constant shows up as a visible jump in near-black greys and in
    // nothing else, which is the hardest kind of colour bug to see.
    const below = srgbToLinearInPlace(new Float32Array([0.0404]))[0];
    const above = srgbToLinearInPlace(new Float32Array([0.0405]))[0];
    expect(Math.abs(above - below)).toBeLessThan(1e-4);
  });

  it("converts EVERY channel, not just the first of each triple", () => {
    // A loop that stepped by 3 rather than by 1 would leave green and blue
    // untouched — which tints the whole pane rather than merely brightening it,
    // and is the single likeliest mistake in a function this short.
    const c = srgbToLinearInPlace(new Float32Array([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]));
    for (const v of c) expect(v).toBeCloseTo(0.2140, 3);
  });

  it("returns the SAME array, because the caller hands it straight on", () => {
    const buf = new Float32Array([0.5]);
    expect(srgbToLinearInPlace(buf)).toBe(buf);
  });
});

/**
 * ⚠ **A SOURCE SWEEP, because the thing that can go wrong is WIRING and no
 * behavioural test reaches it.** `View3D` builds three coloured meshes — the
 * grid, the shaded faces and the wireframe — and each hands a `Float32Array`
 * to a `BufferAttribute` named `"color"`. A fourth mesh added later that skips
 * the conversion would be pale, would look plausible, and nothing would fail.
 * That is exactly how the first three came to be wrong.
 *
 * This is `wiring.test.ts`'s pattern, which the project already uses for six
 * other rules that live in UI wiring rather than in a function.
 */
const SOURCES: Record<string, string> = import.meta.glob("../../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("every colour buffer reaches three.js converted", () => {
  it("has a `color` BufferAttribute at every site and converts all of them", () => {
    const key = Object.keys(SOURCES).find((p) => /(^|\/)View3D\.tsx$/.test(p));
    expect(key, "View3D.tsx moved — this sweep needs to find it").toBeDefined();
    const src = SOURCES[key!];

    /**
     * ⚠⚠ **TWO call forms, because a detector cannot see the one it was not
     * written for.** This matched only `setAttribute("color", new
     * BufferAttribute(...))` until 2026-09-17, when §16.7's lineweight work
     * replaced the wireframe's site with `LineSegmentsGeometry.setColors(...)` —
     * which DOES convert. The sweep counted 2 and failed, **naming the count
     * rather than the blindness**, and the tempting fixes were to lower the floor
     * or to reshape the new code into the old form to suit the guard.
     *
     * ⛔ Either would have left the real hole open: a future `setColors` site that
     * skipped the conversion. So the guard learned the second form instead.
     */
    const sites = [
      ...src.matchAll(/setAttribute\(\s*"color"\s*,\s*new BufferAttribute\(([^)]*)/g),
      ...src.matchAll(/\.setColors\(([^)]*)/g),
    ];
    // If this ever reads zero, the sweep has stopped matching rather than the
    // pane having stopped colouring — the vacuity guard every gate here needs.
    // ⚠ Re-derived 2026-09-17: two `setAttribute` sites (grid, faces) and one
    // `setColors` (the wireframe's edges).
    expect(sites.length).toBeGreaterThanOrEqual(3);

    for (const m of sites) {
      expect(
        m[1],
        `a "color" BufferAttribute built from \`${m[1].trim()}\` without srgbToLinearInPlace — ` +
          "it will be drawn paler than its own colour in the 2D pane (§16.7)",
      ).toContain("srgbToLinearInPlace");
    }
  });
});

describe("what the pane draws for an authored colour", () => {
  it("⚠ round-trips through three.js's output conversion to the AUTHORED hex", () => {
    // The claim the whole fix rests on, stated end to end: an entity coloured
    // `#8c4444` must reach the screen as `#8c4444`. The renderer's output
    // conversion is linear → sRGB, so converting the other way first has to
    // cancel it exactly. Without the fix the buffer holds 0.549 and the screen
    // shows 0.771 — the pale pink that was reported as grey.
    const linearToSrgb = (v: number) =>
      v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;

    const authored = "#8c4444";
    const buffer = srgbToLinearInPlace(Float32Array.from(rgbOf(authored)));
    const onScreen = [...buffer].map(linearToSrgb);

    expect(onScreen[0]).toBeCloseTo(0x8c / 255, 6);
    expect(onScreen[1]).toBeCloseTo(0x44 / 255, 6);
    expect(onScreen[2]).toBeCloseTo(0x44 / 255, 6);

    // And the unconverted buffer does NOT — which is what makes the above a
    // claim about the fix rather than about arithmetic that was always true.
    const unfixed = [...rgbOf(authored)].map(linearToSrgb);
    expect(unfixed[0]).toBeGreaterThan(0x8c / 255 + 0.1);
  });
});
