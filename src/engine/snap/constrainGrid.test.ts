import { describe, expect, it } from "vitest";
import { constrain, type ConstraintSettings } from "./constrain";
import { ISO_U, ISO_V } from "./isometric";
import { Drawing } from "../scene/drawing";
import { WORLD_UCS } from "../scene/ucs";
import { pt } from "../geometry/vec";
import { DEFAULT_SNAPS } from "./snap";

/**
 * §2.3's grid SNAP, at the level a drafter meets it.
 *
 * ⚠⚠ **§2.3 carried an `[OPEN]` marker asking that "both the visual grid and the
 * snap rounding" handle rotation and the isometric lattice, and both halves had
 * been built — with the marker never removed.** Closing it meant checking the
 * claim rather than believing the ✅ eight lines below it, and checking found that
 * `snapIsometric` and the rotated case's pieces were each unit-tested while
 * ⚠ (the rotation is not a snap function at all — it arrives through the UCS
 * frame, `toUcs`/`fromUcs` inside `constrain`; this line used to name a
 * `snapRotated` that has never existed)
 * **`constrain` — the function every pick actually goes through — had no test
 * file at all.**
 *
 * The unit tests prove the lattice arithmetic. These prove the WIRING: that the
 * setting reaches the rounding, and that the rounding happens in the frame. The
 * failure they exclude is the one §2.3 would feel worst — **a lattice a drafter
 * can see and cannot land on**, which is the "arithmetic right, picture wrong"
 * shape this project has met repeatedly.
 */

const S = 1;

const base = (over: Partial<ConstraintSettings> = {}): ConstraintSettings => ({
  gridSnap: true,
  snapSpacing: S,
  ortho: false,
  polar: false,
  polarIncrement: 15,
  polarThreshold: 5,
  osnap: false,
  snaps: { ...DEFAULT_SNAPS },
  ...over,
});

/** An empty drawing: these are about the grid, and object snap is off. */
const empty = () => new Drawing("d", "D");

const at = (settings: ConstraintSettings, cursor = pt(0.9, 0.55)) =>
  constrain(empty(), cursor, 0.1, settings, null).point;

describe("the setting reaches the rounding", () => {
  it("rounds to the SQUARE grid when isometric is off", () => {
    const p = at(base());
    expect(p.x).toBeCloseTo(1, 9);
    expect(p.y).toBeCloseTo(1, 9);
  });

  it("rounds to the ISOMETRIC lattice when it is on", () => {
    // (0.9, 0.55) is nearest u = (0.866, 0.5). The square answer above — (1, 1) —
    // is a point this lattice does not contain at all, so the two cannot be
    // confused and a wire that never got connected would show here.
    const p = at(base({ isometric: true }));
    expect(p.x).toBeCloseTo(ISO_U.x, 9);
    expect(p.y).toBeCloseTo(ISO_U.y, 9);
  });

  it("does not round at all when grid snap is off", () => {
    // The setting has to be able to do nothing, or "it snapped" is untestable.
    const p = at(base({ gridSnap: false, isometric: true }));
    expect(p.x).toBeCloseTo(0.9, 9);
    expect(p.y).toBeCloseTo(0.55, 9);
  });

  it("⚠ lands on the lattice EXACTLY, so a snapped point is one you can return to", () => {
    // Every answer must satisfy p = i·u + j·v for integer i and j. A rounding
    // that was nearly right would let a drafter place two "snapped" points a
    // fraction apart, and the drawing would be wrong in a way no zoom reveals.
    for (const cursor of [pt(0.9, 0.55), pt(-2.3, 1.4), pt(0.02, 0.98), pt(5.5, -3.1)]) {
      const p = at(base({ isometric: true }), cursor);
      const det = ISO_U.x * ISO_V.y - ISO_U.y * ISO_V.x;
      const i = (p.x * ISO_V.y - p.y * ISO_V.x) / det / S;
      const j = (ISO_U.x * p.y - ISO_U.y * p.x) / det / S;
      expect(i, `i for ${cursor.x},${cursor.y}`).toBeCloseTo(Math.round(i), 9);
      expect(j, `j for ${cursor.x},${cursor.y}`).toBeCloseTo(Math.round(j), 9);
    }
  });
});

describe("the rounding happens in the FRAME, which is the ROTATED half", () => {
  /** The world frame turned 45°, which §16.3 makes the whole rotated feature. */
  const turned = { ...WORLD_UCS, name: null, angle: Math.PI / 4 };

  it("snaps to the UCS's own axes, not to world X and Y", () => {
    // A cursor ON a rotated lattice point must not move. In world terms
    // (√2/2, √2/2) is nobody's round number, and a square snap in WORLD space
    // would drag it to (1, 1) — the defect this asserts the absence of.
    const onFrame = pt(Math.SQRT1_2, Math.SQRT1_2);
    const p = at(base({ ucs: turned }), onFrame);
    expect(p.x).toBeCloseTo(onFrame.x, 9);
    expect(p.y).toBeCloseTo(onFrame.y, 9);
  });

  it("and the same cursor DOES move without the rotation, or the case above is vacuous", () => {
    // The guard. If rotation were ignored entirely, the assertion above could
    // pass for the wrong reason on a lattice that happened to contain the point.
    const p = at(base(), pt(Math.SQRT1_2, Math.SQRT1_2));
    expect(p.x).toBeCloseTo(1, 9);
    expect(p.y).toBeCloseTo(1, 9);
  });

  it("carries the ORIGIN too — a frame is a position as well as an angle", () => {
    const moved = { ...WORLD_UCS, name: null, origin: { x: 0.5, y: 0.5, z: 0 } };
    // Lattice points now sit at …, 0.5, 1.5, … in world terms.
    const p = at(base({ ucs: moved }), pt(1.4, 1.4));
    expect(p.x).toBeCloseTo(1.5, 9);
    expect(p.y).toBeCloseTo(1.5, 9);
  });
});
