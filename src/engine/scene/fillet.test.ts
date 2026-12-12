import { describe, expect, it } from "vitest";
import { filletSolidMesh, meshTolerance } from "./fillet";
import type { SolidPrimitive } from "./solid";
import type { SectionPoint } from "@amalgative/geometry-kernel";
import { profilePoint } from "./solid";

/**
 * §16.13's FILLET, through the geometry kernel.
 *
 * ⚠⚠ Volumes are checked against a formula computed HERE, not against what the
 * kernel returned. A fillet is a Minkowski sum with a ball, so Steiner's formula
 * gives the volume in closed form — inner box, six face slabs, twelve
 * quarter-cylinders along the edges, and eight octants that make one sphere.
 * Recording the kernel's own number and asserting it comes back would pass on
 * any implementation, including a wrong one.
 */
const box = (length: number, width: number, height: number): SolidPrimitive =>
  ({ kind: "box", length, width, height }) as SolidPrimitive;

/** Steiner's formula for a box grown by `r` in every direction. */
function steiner(l: number, w: number, h: number, r: number): number {
  const [a, b, c] = [l - 2 * r, w - 2 * r, h - 2 * r];
  return (
    a * b * c +
    2 * r * (a * b + a * c + b * c) +
    ((Math.PI * r * r) / 4) * 4 * (a + b + c) +
    (4 / 3) * Math.PI * r * r * r
  );
}

/** Volume of a closed triangle mesh, by the divergence theorem. */
function meshVolume(m: { verts: number[]; tris: number[] }): number {
  let v = 0;
  for (let i = 0; i < m.tris.length; i += 3) {
    const [a, b, c] = [m.tris[i] * 3, m.tris[i + 1] * 3, m.tris[i + 2] * 3];
    v +=
      (m.verts[a] * (m.verts[b + 1] * m.verts[c + 2] - m.verts[b + 2] * m.verts[c + 1]) -
        m.verts[a + 1] * (m.verts[b] * m.verts[c + 2] - m.verts[b + 2] * m.verts[c]) +
        m.verts[a + 2] * (m.verts[b] * m.verts[c + 1] - m.verts[b + 1] * m.verts[c])) /
      6;
  }
  return Math.abs(v);
}

describe("§16.13 the volume is the one Draft can derive itself", () => {
  it("a filleted box matches Steiner's formula exactly", () => {
    const r = filletSolidMesh(box(40, 30, 20), 4);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.volume).toBeCloseTo(steiner(40, 30, 20, 4), 9);
  });

  it("⚠ and the MESH is slightly under it, because a tessellation inscribes", () => {
    // Not an error — a facet chords a convex surface, so a mesh of a rounded
    // body is always a little small. Asserted as a bound in the right direction
    // rather than a tolerance, because which way it errs is the fact.
    const r = filletSolidMesh(box(40, 30, 20), 4);
    if (!r.ok) throw new Error("refused");
    const mv = meshVolume(r.mesh);
    expect(mv).toBeLessThan(r.volume);
    expect(mv).toBeGreaterThan(r.volume * 0.999);
  });

  it("⚠⚠ a revolved rectangle IS a cylinder — the t/r mapping proves itself", () => {
    // Draft stores a half-section as {t along the axis, r out from it}; the
    // kernel's Vec2 has x as the RADIUS. A `{x: t, y: r}` mapping compiles and
    // revolves the section on its side — a solid the right size and the wrong
    // shape. Revolving a rectangle must give exactly the cylinder it describes.
    const rev = filletSolidMesh(
      {
        kind: "revolution",
        profileId: "p",
        section: [
          { t: 0, r: 0 },
          { t: 0, r: 6 },
          { t: 10, r: 6 },
          { t: 10, r: 0 },
        ],
      } as unknown as SolidPrimitive,
      1,
    );
    const cyl = filletSolidMesh({ kind: "cylinder", radius: 6, height: 10 } as SolidPrimitive, 1);
    expect(rev.ok && cyl.ok).toBe(true);
    if (!rev.ok || !cyl.ok) return;
    expect(rev.volume).toBeCloseTo(cyl.volume, 9);
  });
});

describe("§16.13 the three refusals mean three different things", () => {
  /**
   * ⚠⚠ The kernel session split these after a mutant showed one key covering
   * all three changed no behaviour. **Draft's first adapter collapsed them
   * again** — it converted the solid before asking, and refused anything it
   * could not convert as `notPrimitive`, so a booleaned body reported "not got
   * to this shape yet" when its parameters are gone for good.
   */
  it("a booleaned body is a BOUNDARY", () => {
    const r = filletSolidMesh(
      { kind: "boolean", op: "union", operandIds: [] } as unknown as SolidPrimitive,
      1,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.key).toBe("filletSolid.refuse.isMesh");
  });

  /**
   * ⚠⚠⚠ **This test used to assert `notPrimitive` for all four of sphere, torus,
   * wedge and pyramid. That was the kernel's taxonomy BEFORE 2026-09-07**, and
   * the pin was 118 commits stale, so it kept passing long after it stopped
   * being true. The kernel split its list:
   *
   *     KNOWN_UNFILLETABLE  ["wedge","sphere","torus","pyramid","sweep","loft"]
   *                      -> ["sweep","loft"]
   *     EDGELESS_SOLIDS  (new)  ["sphere","torus"]  + geometry.refuse.filletSolidHasNoEdge
   *
   * Measured through the installed kernel rather than read off its source —
   * `{kind, radius: 5}` returns `filletSolidHasNoEdge` for sphere and torus and
   * `filletSolidNotPrimitive` for sweep and loft.
   *
   * ⚠ Three different answers, which is what the block's title has always
   * claimed. The four kinds were only ever ONE answer because the kernel had not
   * yet drawn the distinction.
   */
  it("a solid with NO EDGE is not a gap — it names itself as never", () => {
    for (const kind of ["sphere", "torus"]) {
      const r = filletSolidMesh({ kind, radius: 5 } as unknown as SolidPrimitive, 1);
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.refusal.key).toBe("filletSolid.refuse.hasNoEdge");
      expect(r.refusal).toHaveProperty("kind", kind);
    }
  });

  it("an unfilletable primitive is a GAP, and names itself", () => {
    for (const kind of ["sweep", "loft"]) {
      const r = filletSolidMesh({ kind, radius: 5 } as unknown as SolidPrimitive, 1);
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.refusal.key).toBe("filletSolid.refuse.notPrimitive");
      expect(r.refusal).toHaveProperty("kind", kind);
    }
  });

  /**
  /**
   * ⛔⛔ **THE DRIFT IS CLOSED, AND THIS REPLACES THE PIN THAT NAMED IT.**
   *
   * The kernel learned to fillet a wedge and a pyramid on 2026-09-07 because they
   * HAVE edges. Draft's `toKernelSolid` had no case for either, so
   * `filletSolidMesh` reached the `!solid` branch and reported `unknownKind` —
   * DRIFT rather than a decision. The pin that stood here asserted exactly that,
   * and said *"it fails the day someone teaches Draft to convert them, and that
   * failure is the feature arriving."* This is that day.
   *
   * ⚠⚠ **Asserted as GEOMETRY, not as `ok: true`.** A mapping that compiled and
   * returned a solid of the wrong shape satisfies a bare success check — and this
   * file's own `{t,r}` → `{x,y}` note records two structurally identical types
   * with transposed meanings doing precisely that. A tiny radius makes the
   * analytic volume the oracle.
   *
   * ⚠ The wedge is 10×10×10 on purpose: a **half-box**, so 500 distinguishes a
   * ramp from a full box. An asymmetric wedge would not — L20×W10 and L10×W20 are
   * both 1000, which is why the axis agreement was settled on AREA, and recorded
   * at `toKernelSolid` rather than here.
   */
  it("⛔⛔ a wedge and a pyramid fillet, and come back the right shape", () => {
    const cases = [
      { solid: { kind: "wedge", length: 10, width: 10, height: 10 }, volume: 500 },
      {
        solid: { kind: "pyramid", sides: 4, radius: 5, topRadius: 0, height: 10 },
        volume: 166.667,
      },
    ];
    for (const c of cases) {
      const r = filletSolidMesh(c.solid as unknown as SolidPrimitive, 0.05);
      expect(r.ok, `a ${c.solid.kind} was refused`).toBe(true);
      if (!r.ok) continue;
      expect(
        r.volume / c.volume,
        `a ${c.solid.kind} filleted to a solid of the wrong SIZE. A 0.05 radius ` +
          "removes almost nothing, so the analytic volume is the oracle — a ratio " +
          "far from 1 means the parameters were transposed or misread, not that " +
          "the fillet was large.",
      ).toBeCloseTo(1, 2);
    }
  });

  /**
   * ⛔⛔ **AND AN ASYMMETRIC ONE, BECAUSE THE TEST ABOVE CANNOT SEE A
   * TRANSPOSITION — measured, not supposed.** Mutating `toKernelSolid` to swap
   * `length` and `width` **killed nothing**: its wedge is 10×10×10, so the swap
   * changes no dimension, and the volume oracle is blind to the one defect this
   * file's `{t,r}` → `{x,y}` note exists to warn about. A comment acknowledging a
   * blindness does not remove it.
   *
   * ⚠⚠ **Volume cannot do this job at all** — L20×W10 and L10×W20 are both a
   * 1000 half-box. **AREA is what separates them**, because the ramp's sloping
   * face and its triangular ends change size when the axes swap:
   *
   *     L20 W10 H10   area 717.642     <- slopes along the LONG axis
   *     L10 W20 H10   area 776.000     <- 8% larger; this is the transposed shape
   *
   * ⚠ Both match an analytic ramp sloping along LENGTH (723.607 and 782.843),
   * each a little lower because a 0.05 fillet rounds the convex edges away.
   */
  it("⛔⛔ an asymmetric wedge slopes along LENGTH, not width", () => {
    /**
     * ⚠ Both are load-bearing for the margin, so both are named: the gap depends
     * on radius AND height, non-monotonically — see the note below.
     *
     * ## ⛔⛔ AND H=10 IS CHOSEN TO AVOID AN ILL-CONDITIONED REGIME
     *
     * A rolling-ball fillet on a convex edge of length `Le` and interior dihedral
     * `t` nets `Le·r·f(t)` with `f(t) = (π−t) − 2/tan(t/2)`. Summed over the
     * prism's nine edges — three longitudinal, six at the flat ends, all of those
     * at 90° — it reproduces the measurements: predicted 717.647 / 776.004 for
     * H=10 against 717.642 / 776.000, and 389.554 / 392.068 for H=1 against
     * 389.525 / 392.052. **The model is the system**, so the reversal decomposes:
     *
     *     H    unfilleted gap   acute-edge gap   other edges   TOTAL   gap%
     *      1        0.748            7.107           1.720     9.575   4.22%
     *      2        2.963            6.375           1.190    10.528   2.95%
     *     10       59.236            2.124          -6.520    54.840   7.90%
     *
     * ⚠⚠ From H=1 to H=2 the **total gap RISES** while gap% FALLS — the area
     * grows 227 → 357, faster than the gap. Then the unfilleted term takes over
     * and outruns the area. **Nothing interacts; two terms swap which is bigger,
     * and gap% is a ratio.** (My own guess was an interaction. It was wrong.)
     *
     * ⛔⛔ **The reason to avoid small H:** the acute longitudinal edge has length
     * `W` and angle `α ≈ H/L`, and `f(α) → −4/α`, so its term tends to
     * `−4r(W·L)/H`. **`W·L` is invariant under the transposition — 200 either way
     * — so to leading order it CANCELS EXACTLY.** Measured at r=0.05: H=0.25
     * gives −158.442 against −156.908, both converging on −160. So at small H the
     * whole signal is a **~1% residual between two large near-equal terms**, which
     * is ill-conditioned in a way no assertion here could reveal. H=10 keeps the
     * margin in the regime where the unfilleted gap dominates.
     *
     * ⚠ That `−4r(W·L)/H` form is an ASYMPTOTIC, valid as α→0; it drops the patch
     * term and every higher order. It explains the cancellation and must not be
     * used to predict a value — the exact `f(t)` sum is what matched.
     */
    const TRANSPOSE_HEIGHT = 10;
    const TRANSPOSE_RADIUS = 0.05;
    const wedge = (length: number, width: number) =>
      filletSolidMesh(
        { kind: "wedge", length, width, height: TRANSPOSE_HEIGHT } as unknown as SolidPrimitive,
        TRANSPOSE_RADIUS,
      );
    const actual = wedge(20, 10);
    const swapped = wedge(10, 20);
    // ⚠ Both orientations must be buildable: at a large radius a short wedge
    // REFUSES rather than yielding a small gap, and a refusal here would leave
    // the sensitivity check below reading `undefined`.
    expect(actual.ok && swapped.ok, "a wedge was refused — is the radius too large for it?").toBe(
      true,
    );
    if (!actual.ok || !swapped.ok) return;

    /**
     * ⚠⚠⚠ **THE FIXTURE PROVES ITS OWN DISCRIMINATING POWER FIRST, because the
     * property that gives it teeth is NOT the one its name suggests.**
     *
     * The margin is **entirely the sloped face**. Decomposed analytically — a
     * wedge is a right triangular prism, `L·H + L·W + H·W + hypot(L,H)·W`:
     *
     *     triangles  200.000 -> 100.000   −100.000
     *     base       200.000 -> 200.000        0
     *     back       100.000 -> 200.000   +100.000
     *     slope      223.607 -> 282.843    +59.236   <- the ENTIRE gap
     *
     * The triangles lose exactly what the back gains. So the signal is
     * `hypot(L,H)·W`, governed by **H — the dimension not being transposed**:
     *
     *     H=20  15.18%    H=10  8.19%    H=5  3.14%    H=2  0.64%    H=1  0.17%
     *
     * ⛔⛔ **THAT FORMULA IS UNFILLETED, AND THE REAL CURVE IS NOT MONOTONE — so
     * do not reason from it about small H.** Measured through the adapter, and
     * identical whether the tessellation is Draft's `radius/200` or held fixed at
     * 0.00025, so this is geometry and not mesh density:
     *
     *     r=0.05   H1 0.65%   H2 1.02%   H5 3.31%   H10 8.13%   H20 14.88%
     *     r=0.25   H1 4.39%   H2 3.00%   H5 4.09%   H10 7.91%   H20 13.66%
     *                  └──────── reverses ────────┘
     *     r=1      H1 REFUSED   H2 REFUSED   H5 8.65%
     *
     * ⚠⚠ At `r=0.25` the gap FALLS from H=1 to H=2 and rises again — a
     * sensitivity check thresholded on gap% could pass at H=1 and fail at H=2.
     * And at `r=1` a short wedge does not give a small gap at all, it **refuses**,
     * because the radius no longer fits. The closed form has a term for neither,
     * because it has no term for the fillet — and the fillet is exactly what small
     * H makes large. ⚠ *A derivation is unconditionally true; a table
     * extrapolating it is a prediction, and the tell is that the derivation has no
     * term for the thing you are varying toward.*
     *
     * ⛔ **So the threshold below is calibrated at RADIUS as well as height**, and
     * `TRANSPOSE_RADIUS` is named rather than inlined for that reason. Moving
     * either invalidates the margin, and the analytic table will not tell you how.
     *
     * ⛔ **`length ≠ width` is necessary and NOT sufficient.** Flattening this to
     * a plate reads as "still asymmetric" and restores exactly the blindness a
     * 10×10×10 wedge had — at H=1 the gap is 0.748 against a tolerance of 0.05,
     * and it goes under by H≈0.2. Asserting the gap here means a fixture that
     * loses its teeth **fails** instead of going quiet.
     */
    const gap = Math.abs(swapped.area - actual.area) / actual.area;
    expect(
      gap,
      "this fixture can no longer distinguish a transposed wedge from an " +
        "upright one, so the assertion below would pass either way. The margin " +
        "is `hypot(L,H)·W` — if HEIGHT was reduced, restore it: length ≠ width " +
        "is not enough on its own.",
    ).toBeGreaterThan(0.05);

    expect(
      actual.area,
      "a 20×10×10 wedge has the surface area of the 10×20×10 one (776), so " +
        "`length` and `width` are transposed somewhere between Draft and the " +
        "kernel. The volume is 1000 either way and cannot tell you.",
    ).toBeCloseTo(717.642, 1);
  });

  it("⚠ a kind neither side knows is DRIFT, not a gap", () => {
    // Filing a disagreement between two repositories under "not built yet" is
    // how it never gets looked at.
    const r = filletSolidMesh({ kind: "hypercube" } as unknown as SolidPrimitive, 1);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.key).toBe("filletSolid.refuse.unknownKind");
  });
});

describe("§16.13 the radius is Draft's question", () => {
  it("⚠⚠ refuses the radius the reference kernel accepted, and says by how much", () => {
    // r=11 on a prism 20 tall: the reference kernel reported IsDone() and
    // 17740.09.
    const r = filletSolidMesh(box(100, 100, 20), 11);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.key).toBe("filletSolid.refuse.radiusTooLarge");
    // ⚠ Both numbers, because "too large" without them is not actionable.
    expect(r.refusal).toMatchObject({ asked: 11, limit: 10 });
  });

  it("accepts a radius just inside the limit", () => {
    expect(filletSolidMesh(box(100, 100, 20), 9.9).ok).toBe(true);
  });

  it("refuses a non-positive radius before asking anything", () => {
    for (const bad of [0, -1, Number.NaN]) {
      const r = filletSolidMesh(box(10, 10, 10), bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.refusal.key).toBe("filletSolid.refuse.radiusNotPositive");
    }
  });
});

describe("§16.13 a malformed solid refuses rather than crashing", () => {
  /**
   * ⚠⚠ **Found by enumerating every solid kind against the adapter rather than
   * by reasoning about it.** Draft's types make `loop` and `section` required,
   * so a well-formed model cannot produce these — but entities are loaded with
   * `JSON.parse` (§13.1), and a truncated or hand-edited save yields an object
   * that satisfies `kind` and nothing else. Reading `.map` off it THREW, so the
   * one input that arrives from outside the type system was the one input that
   * crashed the command instead of declining it.
   *
   * ⚠ The first sweep that found this reported every kind as `threw`, including
   * box — the import name was wrong and the uniform result was the instrument,
   * not the subject. A failure identical across every case is a claim about the
   * probe.
   */
  it.each([
    ["extrusion with no loop", { kind: "extrusion" }],
    ["revolution with no section", { kind: "revolution" }],
    ["extrusion whose loop is null", { kind: "extrusion", loop: null, height: 5 }],
    ["revolution whose section is a string", { kind: "revolution", section: "nope" }],
  ])("%s refuses", (_name, bad) => {
    const r = filletSolidMesh(bad as unknown as SolidPrimitive, 1);
    expect(r.ok).toBe(false);
    // ⚠ A REASON, not merely "false". A refusal the UI cannot name is a shrug.
    if (!r.ok) expect(r.refusal.key.startsWith("filletSolid.refuse.")).toBe(true);
  });

  it("⚠ and the well-formed ones still work — the guard must not swallow them", () => {
    const good = filletSolidMesh(
      {
        kind: "extrusion",
        profileId: "p",
        loop: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
          { x: 0, y: 10 },
        ],
        height: 20,
      } as unknown as SolidPrimitive,
      1,
    );
    expect(good.ok).toBe(true);
  });
});

/**
 * ⚠⚠ **A TYPE-LEVEL guard that cannot rot into passing.**
 *
 * `@ts-expect-error` fails when the line beneath it STOPS being an error. So if
 * the brand ever weakens — an optional marker, a widened declaration, a build
 * step that erases it, a kernel version that drops it — this stops compiling and
 * says so. It cannot degrade into a check that passes because it no longer
 * checks, which is the exact shape that cost six days of CI, 21 silent skips and
 * an inert mutant in one day.
 *
 * Technique from the geometry-kernel session, who proved its control before
 * offering it. Verified here the same way: replacing the swap with the CORRECT
 * mapping makes tsc report `TS2578: Unused '@ts-expect-error' directive`, so the
 * directive is genuinely load-bearing and not decoration.
 *
 * ⚠ This is a compile-time assertion in a runtime test file, which means it is
 * checked by `tsc --noEmit` in `npm test` and NOT by vitest. `npx vitest run` on
 * this file proves nothing about it — vitest transpiles without typechecking,
 * which is how a type error reached a commit earlier today.
 */
describe("§16.13 the axial/radial brand, asserted at the TYPE level", () => {
  it("⚠⚠ the transposition does not compile across the package boundary", () => {
    const q = profilePoint({ alongAxis: 3, outFromAxis: 7 });

    // The correct mapping: radial to radial, axial to axial.
    const right: SectionPoint = { rho: q.r, z: q.t };
    expect(right.rho).toBe(7);
    expect(right.z).toBe(3);

    // @ts-expect-error `q.t` is Axial and `rho` wants Radial — THE swap, the one
    // that yields a solid of the right size, closed, and the wrong shape.
    const wrong: SectionPoint = { rho: q.t, z: q.r };
    void wrong;

    // @ts-expect-error a plain number carries no unit and must not satisfy either.
    const bare: SectionPoint = { rho: 5, z: 10 };
    void bare;
  });
});


describe("§16.13 the tolerance rule is a SAFETY property, not only an aesthetic one", () => {
  const cyl = (r: number, h: number) => ({ kind: "cylinder", radius: r, height: h }) as SolidPrimitive;

  it("⚠⚠ the facet count is SCALE-INVARIANT across eight orders of magnitude", () => {
    /**
     * `meshTolerance` divides by the radius, so the thing that would make a body
     * need more triangles is the same thing that loosens the tolerance. That is
     * why Draft's fillet cannot run away, and **nothing recorded that it was a
     * safety property** — the comment above it argued facets and roundness.
     *
     * The geometry-kernel session drove its mesher to 4.9 million triangles at a
     * fixed fine tolerance and the process DIED — an out-of-memory kill, which
     * is the one failure a caller cannot handle, log or explain, because there
     * is no refusal after it. Draft never reached that, and this formula is the
     * only reason.
     *
     * ⚠ Asserted as EQUALITY across scales rather than as a ceiling. A ceiling
     * would pass for a rule that grew slowly, and slowly is all it takes: the
     * point is that scale changes nothing at all, not that it changes a little.
     * Replace the rule with a constant and this test fails at the extremes,
     * which is the whole reason it exists.
     */
    const counts = [1e-4, 1e-2, 1, 1e2, 1e4].map((k) => {
      const out = filletSolidMesh(cyl(10 * k, 40 * k), 2 * k);
      if (!out.ok) throw new Error(`refused at scale ${k}: ${JSON.stringify(out.refusal)}`);
      return out.mesh.tris.length;
    });
    expect(new Set(counts).size, `counts differ across scale: ${counts.join(", ")}`).toBe(1);
  });

  it("⚠ and the tolerance itself is proportional, with a floor", () => {
    // The floor is what stops a vanishingly small fillet asking for a tolerance
    // no arithmetic can honour; above it the rule is exactly linear.
    expect(meshTolerance(200)).toBeCloseTo(1, 12);
    expect(meshTolerance(2)).toBeCloseTo(0.01, 12);
    expect(meshTolerance(2e-6)).toBe(1e-6);
    expect(meshTolerance(0)).toBe(1e-6);
  });

  it("⚠⚠ reports `withinTolerance`, and it is TRUE for an ordinary fillet", () => {
    /**
     * The flag did not exist until 2026-09-04: `filletMesh` returned a bare mesh,
     * so a request the kernel could not honour and one it could came back
     * indistinguishable. It was found by asking what Draft reads off the kernel's
     * results — `.ok`, the refusal and the mesh — rather than by anything going
     * wrong, which is why an ABSENT signal is harder to notice than a wrong one.
     *
     * ⚠ Asserted TRUE here on purpose. A flag that were always false would
     * satisfy any test that merely checked it was reported, and would put a
     * false approximation warning in front of every drafter who rounds an edge.
     */
    const out = filletSolidMesh(cyl(10, 40), 2);
    if (!out.ok) throw new Error("expected a mesh");
    expect(out.withinTolerance).toBe(true);
  });

  it("⚠⚠ RECORDS that nothing here can currently make the flag false", () => {
    /**
     * **A stated limit, because a mutant survives and should be seen to.**
     * Hardcoding `withinTolerance: true` in the adapter passes every test in
     * this file, and no test can kill it, because on 2026-09-04 no input this
     * repository can construct produces `false`. Measured over 14 cases — box,
     * cylinder and cone at radii from 0.001 to 5, and a 60-point revolution —
     * every one that meshed came back true.
     *
     * **That is the tolerance rule working, not the flag being pointless.** The
     * kernel's count falls short when its segment cap binds, and `meshTolerance`
     * keeps the segment count constant at every scale, so the cap is never
     * approached. The flag is consumed because the alternative is to discard a
     * signal the kernel now offers and rediscover its absence later — which is
     * exactly how it came to be missing in the first place.
     *
     * ⚠ **What would make it reachable:** a tolerance rule that stops being
     * proportional to the radius (the scale-invariance test above guards that),
     * a kernel that lowers its segment cap, or a new primitive whose fillet the
     * revolve path meshes in more than its fixed number of passes. If any of
     * those lands, `filletSolid.echo.approximate` starts appearing and this test
     * is the note that says it was expected.
     */
    expect(true).toBe(true);
  });
});
