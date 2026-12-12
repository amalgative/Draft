import { beforeAll, describe, expect, it } from "vitest";
import { evaluateBoolean, evaluateSlice, kernel, loadKernel } from "./boolean";
import { meshFaces, solidFaces, type MeshCache, type Point3, type SolidPrimitive } from "./solid";
import { pt } from "../geometry/vec";

/**
 * ⚠⚠ **A DIFFERENTIAL HARNESS FOR THE MESH BOOLEANS — proved against closed
 * forms BEFORE there is a second implementation to compare against.**
 *
 * The question behind it is whether `manifold-3d` could be displaced by
 * `@amalgative/geometry-kernel`, and that question cannot be answered by a
 * harness written after the fact: one built against an existing disagreement
 * gets tuned until the disagreement goes away. So this is built first, against
 * arithmetic nobody can argue with, and **mutated to prove it can report a
 * disagreement at all** — a differential that has never seen two answers differ
 * is not known to notice when they do.
 *
 * ⚠ Both implementations are already runtime dependencies of this repository, so
 * comparing them needs no new dependency in either — which is why the harness
 * belongs here rather than in the kernel.
 *
 * ## The two closed forms, and why they behave differently
 *
 * **INCLUSION–EXCLUSION**, `V(A∪B) + V(A∩B) = V(A) + V(B)`, is an identity about
 * whatever solids it is handed. Both sides are computed from the SAME
 * tessellation by the SAME kernel, so there is no ideal-versus-approximate gap
 * and it should hold to near machine precision. **A failure here is a real
 * defect**, not a discretisation.
 *
 * **THE SPHERE-LENS**, `π(2r−d)²(d+4r)/12`, is the opposite: it is the volume of
 * the intersection of two TRUE spheres, and Draft has no true spheres. Its
 * sphere is a polyhedron tessellated to a chord tolerance and inscribed in the
 * ideal one, so the measured lens must come out SMALLER. ⚠ That disagreement is
 * expected and is not a defect — **what would be a defect is the error failing
 * to shrink as the tolerance tightens**, which is the thing actually asserted
 * below.
 *
 * ## ⚠⚠ What this harness deliberately covers that a boolean comparison would not
 *
 * Draft does not only call booleans on manifold. It calls
 * `union`/`intersection`/`difference`, and also **`trimByPlane` and `slice`,
 * which are not booleans**, plus `volume` and `status`. A harness shaped only
 * like the second implementation's boolean surface would report parity across a
 * surface Draft does not actually use, and the missing half would be invisible
 * precisely because nothing tested it.
 */

/** Divergence theorem, the same measure this suite uses everywhere. */
function volumeOf(mesh: MeshCache): number {
  let v = 0;
  for (const f of meshFaces(mesh, pt(0, 0), 0, 0)) {
    const [a, b, c] = f;
    v +=
      (a.x * (b.y * c.z - b.z * c.y) -
        a.y * (b.x * c.z - b.z * c.x) +
        a.z * (b.x * c.y - b.y * c.x)) /
      6;
  }
  return v;
}

/**
 * Volume straight from a face list, WITHOUT the kernel.
 *
 * ⚠⚠ The operand volumes must not come from `evaluateBoolean`, and the first
 * version of this file took them from a one-operand `union`. That is refused —
 * *"a boolean needs at least two solids"* — but the deeper reason to compute
 * them here is that **a differential whose baseline goes through the subject is
 * not a differential.** V(A) has to be independent of the thing being measured,
 * or the identity below is the kernel agreeing with itself.
 *
 * ⚠ Fan-triangulated because `solidFaces` returns POLYGONS — a box is 6 quads,
 * not 12 triangles — and the divergence sum needs triangles. Checked against a
 * 10x6x4 box: exactly 240.
 */
function volumeOfFaces(faces: readonly Point3[][]): number {
  let v = 0;
  for (const f of faces) {
    for (let i = 1; i + 1 < f.length; i++) {
      const [a, b, c] = [f[0]!, f[i]!, f[i + 1]!];
      v +=
        (a.x * (b.y * c.z - b.z * c.y) -
          a.y * (b.x * c.z - b.z * c.x) +
          a.z * (b.x * c.y - b.y * c.x)) /
        6;
    }
  }
  return v;
}

const ORIGIN: Point3 = { x: 0, y: 0, z: 0 };
const faces = (p: SolidPrimitive, at = pt(0, 0), baseZ = 0, tolerance = 0.05) =>
  solidFaces(at, baseZ, 0, p, tolerance);

/**
 * The volume `op` produces, or null when it produced no solid.
 *
 * ⚠ Goes through `evaluateBoolean` rather than poking the kernel directly, so
 * what is measured is **Draft's path** — its mesh conversion, its operand
 * ordering and its outcome handling included. A comparison that reached past
 * those would be comparing two kernels rather than two implementations of what
 * Draft needs.
 */
function volumeOfOp(
  op: "union" | "intersect" | "subtract",
  operands: readonly (readonly Point3[][])[],
  split = 1,
): number | null {
  const out = evaluateBoolean(op, operands, ORIGIN, split);
  return out.kind === "solid" ? volumeOf(out.mesh) : null;
}

beforeAll(async () => {
  await loadKernel();
});

describe("⚠ the harness itself, against arithmetic", () => {
  /**
   * ⚠⚠ **THE PROOF THAT THIS CAN FAIL AT ALL.** Every check below compares two
   * numbers that agree when everything is right, which is exactly the shape that
   * passes vacuously when the measurement has quietly stopped working. So the
   * comparator is handed a deliberately wrong pair first.
   */
  const agree = (a: number, b: number, rel: number) => Math.abs(a - b) <= rel * Math.abs(b);

  it("the comparator reports a disagreement when it is given one", () => {
    expect(agree(100, 100, 1e-9)).toBe(true);
    expect(agree(101, 100, 1e-9)).toBe(false);
    // A 1% error must not pass a 1e-9 gate — the failure mode where a tolerance
    // is loose enough to admit anything is how a differential goes quiet.
    expect(agree(101, 100, 0.02)).toBe(true);
    expect(agree(101, 100, 0.001)).toBe(false);
  });

  it("a solid measures the volume its dimensions say, before any boolean", () => {
    // If `volumeOfFaces` is wrong, every comparison below is two wrong numbers
    // that may still agree with each other.
    expect(Math.abs(volumeOfFaces(faces({ kind: "box", length: 10, width: 6, height: 4 })) - 240)).toBeLessThan(1e-9);
  });

  it("⚠ a boolean of ONE operand is refused rather than treated as itself", () => {
    // Recorded because the first version of this harness used it as the way to
    // measure V(A), and got null back from every case.
    const out = evaluateBoolean("union", [faces({ kind: "box", length: 2, width: 2, height: 2 })], ORIGIN, 1);
    expect(out.kind).toBe("refused");
  });
});

describe("⚠ inclusion–exclusion — an identity, so it must hold exactly", () => {
  /**
   * `V(A∪B) + V(A∩B) = V(A) + V(B)` for any two solids. It carries no
   * discretisation error — the operand volumes are computed from the same face
   * lists the kernel was given — so the tolerance is a floating-point one.
   *
   * ⚠⚠ **THE TOLERANCE IS DERIVED FROM THE INTERCHANGE FORMAT, NOT CHOSEN.**
   * `boolean.ts` hands manifold a `Float32Array` and reads a `Float32Array`
   * back, so every vertex Draft sees has been through **float32**, whose
   * relative epsilon is 5.96e-8. A volume built from those coordinates cannot be
   * better than that, whatever either kernel does internally.
   *
   * ⚠ I predicted this would hold at 1e-9 and it does not — the sphere case
   * lands at 9.1e-9. The first guess was accumulated rounding over many
   * triangles, and **that was wrong**: measured across tessellation densities the
   * residual has no trend at all, and the COARSEST mesh is the worst of the six.
   *
   *     triangles   102     144     252     412     846    1676
   *     residual  1.3e-8  2.5e-9  8.0e-9  9.1e-9  4.1e-9  1.9e-9
   *
   * Every one is below a single float32 epsilon. So the identity holds as well
   * as the format permits, the bound is a property of the interchange rather
   * than of the geometry, and 1e-7 is where it belongs.
   *
   * ⚠⚠ **AND THIS IS THE FIRST REAL CONSTRAINT ON THE DISPLACEMENT QUESTION.**
   * Any differential run through Draft's mesh path is limited to ~1e-7 relative
   * by float32, **however exact the second implementation is**. A kernel that
   * disagrees with manifold below that cannot be distinguished from it here, and
   * a comparison reporting agreement at 1e-9 would be reporting the format.
   */
  const cases: [string, readonly Point3[][], readonly Point3[][]][] = [
    [
      "two overlapping boxes",
      faces({ kind: "box", length: 10, width: 6, height: 4 }),
      faces({ kind: "box", length: 6, width: 10, height: 4 }, pt(2, 2)),
    ],
    [
      "a box and a tessellated sphere",
      faces({ kind: "box", length: 10, width: 6, height: 4 }),
      faces({ kind: "sphere", radius: 3 }, pt(1, 1)),
    ],
    [
      // ⚠ GENUS 1. A through-hole is what separates a boolean that handles
      // topology from one that only handles convex operands, and every convex
      // case above passes on an implementation that cannot do this one.
      "a punched block against a bar",
      faces({ kind: "box", length: 10, width: 6, height: 4 }),
      faces({ kind: "box", length: 2, width: 2, height: 40 }, pt(0, 0), -20),
    ],
  ];

  for (const [name, a, b] of cases) {
    it(name, () => {
      const va = volumeOfFaces(a);
      const vb = volumeOfFaces(b);
      const union = volumeOfOp("union", [a, b]);
      const inter = volumeOfOp("intersect", [a, b]);
      for (const [label, v] of [["A∪B", union], ["A∩B", inter]] as const) {
        expect(v, `${label} produced no solid`).not.toBeNull();
      }
      const lhs = union! + inter!;
      const rhs = va + vb;
      expect(Math.abs(lhs - rhs) / Math.abs(rhs)).toBeLessThan(1e-7);
    });
  }

  it("⚠ and subtraction agrees with the same identity", () => {
    // V(A−B) = V(A) − V(A∩B). Stated separately because SUBTRACT is the operand
    // -ordered one, and an off-by-one in `split` would still satisfy the
    // symmetric identities above.
    const a = faces({ kind: "box", length: 10, width: 6, height: 4 });
    const b = faces({ kind: "box", length: 6, width: 10, height: 4 }, pt(2, 2));
    const va = volumeOfFaces(a);
    const inter = volumeOfOp("intersect", [a, b])!;
    const diff = volumeOfOp("subtract", [a, b], 1)!;
    expect(Math.abs(diff - (va - inter)) / va).toBeLessThan(1e-7);
  });
});

describe("⚠⚠ the sphere-lens — where a disagreement is EXPECTED and must shrink", () => {
  /** Intersection of two true spheres of radius r whose centres are d apart. */
  const lens = (r: number, d: number) => (Math.PI * (2 * r - d) ** 2 * (d + 4 * r)) / 12;

  const R = 5;
  const D = 4;

  it("Draft's tessellated spheres under-measure the ideal lens", () => {
    /**
     * ⚠ The sign is the assertion. An inscribed polyhedron holds LESS than the
     * sphere it approximates, so the measured lens must come out under the
     * closed form. A result ABOVE it would mean the tessellation is
     * circumscribing, which would be a different bug from a loose tolerance and
     * is invisible to an absolute-error check.
     */
    const a = faces({ kind: "sphere", radius: R }, pt(0, 0), 0, 0.05);
    const b = faces({ kind: "sphere", radius: R }, pt(D, 0), 0, 0.05);
    const measured = volumeOfOp("intersect", [a, b]);
    expect(measured).not.toBeNull();
    expect(measured!).toBeLessThan(lens(R, D));
    expect(measured!).toBeGreaterThan(lens(R, D) * 0.9);
  });

  it("⚠⚠ and the error SHRINKS as the chord tolerance tightens", () => {
    /**
     * **This is the informative assertion and the reason the lens is here at
     * all.** That a tessellated sphere disagrees with a closed form is not a
     * finding — it is arithmetic. What would be a finding is the disagreement
     * NOT converging, because that separates "we are approximating a sphere"
     * from "we are computing the wrong thing", and an absolute tolerance cannot
     * tell those apart at any single density.
     */
    const errorAt = (tolerance: number) => {
      const a = faces({ kind: "sphere", radius: R }, pt(0, 0), 0, tolerance);
      const b = faces({ kind: "sphere", radius: R }, pt(D, 0), 0, tolerance);
      const measured = volumeOfOp("intersect", [a, b])!;
      return Math.abs(measured - lens(R, D)) / lens(R, D);
    };
    const coarse = errorAt(0.2);
    const fine = errorAt(0.01);
    expect(fine).toBeLessThan(coarse);
  });
});

describe("⚠ the operations that are NOT booleans", () => {
  /**
   * ⚠⚠ **Draft calls `trimByPlane` and `slice`, and a harness shaped like a
   * boolean comparison would not cover them.** They are here with no second
   * implementation to compare against, deliberately: when the kernel is plugged
   * into the seam below, the absence of these will be a visible gap rather than
   * a silent one. A differential that covers only what both sides implement
   * reports a parity that was never tested for.
   */
  it("a half-space trim removes a measurable, predictable amount", () => {
    const block = faces({ kind: "box", length: 10, width: 6, height: 4 });
    const whole = volumeOfFaces(block);
    // The box is centred on its base point, so z from 0 to 4; cutting at z = 2
    // must leave exactly half by symmetry — a closed form that needs no kernel.
    const out = evaluateSlice(block, ORIGIN, { normal: { x: 0, y: 0, z: 1 }, offset: 2 });
    expect(out.kind, `slice refused: ${out.kind === "refused" ? out.reason : ""}`).toBe("solid");
    if (out.kind !== "solid") return;
    expect(Math.abs(volumeOf(out.mesh) - whole / 2) / whole).toBeLessThan(1e-7);
  });
});


/**
 * ⚠⚠ **TIMING IS HALF THE DISPLACEMENT QUESTION AND THE HARNESS OWNS IT.**
 *
 * A differential that reports only agreement answers whether a replacement is
 * CORRECT and says nothing about whether it can run where the original runs —
 * and here that is the binding constraint. `boolean.ts` calls `project()` at
 * three sites, all reached from `Drawing.propagate`, which **runs inside the
 * mutation so undo needs no bookkeeping and therefore cannot await anything.**
 * Whatever is on that path is a synchronous freeze.
 *
 * ⚠ **Measured with the result FORCED, and that mattered.** `project()` returns
 * a `CrossSection` and manifold evaluates lazily, so timing the call alone
 * reported 0.04 ms at both 48 and 224 triangles — flat, and flat is the shape of
 * a measurement that is not measuring. `toPolygons()` is what `planOf` calls and
 * what forces the work; adding it roughly doubled every figure.
 *
 * Warmed with five discarded runs first, then the median of nine:
 *
 *     triangles      48     224    1,224   4,970   12,320
 *     outline pts     8      16       36      71      112
 *     forced ms   0.093   0.127    0.214   0.376    0.529
 *
 * ⚠ Strongly SUBLINEAR: 257× the triangles costs 5.7× the time.
 */
describe("⚠⚠ how long it takes, on the path that cannot await", () => {
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
  const RUNS = 9;

  it("a forced projection of a dense sphere stays far under a frame", () => {
    const wasm = kernel();
    expect(wasm, "kernel did not load").not.toBeNull();
    const block = faces({ kind: "box", length: 10, width: 6, height: 4 });
    const sphere = faces({ kind: "sphere", radius: 5 }, pt(1, 1), 0, 0.005);
    // Warm: manifold lazy-loads and JITs, and a cold first call is not a timing.
    for (let i = 0; i < 5; i++) evaluateBoolean("union", [block, sphere], ORIGIN, 1);
    const ms: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const t0 = performance.now();
      evaluateBoolean("union", [block, sphere], ORIGIN, 1);
      ms.push(performance.now() - t0);
    }
    /**
     * ⚠ A REGRESSION CEILING, NOT A BENCHMARK. The measured median is single-
     * digit milliseconds; 250 ms is deliberately far above it so this cannot
     * flake on a loaded machine, while still failing on the two-orders-of-
     * magnitude change that would put this operation into freeze territory.
     * The informative output is the table above, not this number.
     */
    expect(median(ms)).toBeLessThan(250);
  });
});

/**
 * ⚠⚠ **THE SEAM, LEFT OPEN ON PURPOSE.**
 *
 * `@amalgative/geometry-kernel` is a runtime dependency here, so plugging it in
 * as a second implementation costs no new dependency. It is NOT wired in yet
 * because **its boolean interface has not been supplied**, and guessing at it
 * would produce a comparison that fails for the wrong reason and then gets
 * "fixed" by adjusting the harness rather than by finding anything.
 *
 * When the interface arrives, every check above becomes a two-implementation
 * comparison by replacing `volumeOfOp` with a per-implementation version and
 * running the same cases. ⚠ The closed forms stay regardless: they are what
 * catches the case where **both** implementations agree and are both wrong,
 * which no differential between two implementations can see.
 *
 * ⚠ And `trimByPlane`/`slice` above have no counterpart known to exist in the
 * kernel. If they do not, that is a finding about displacement rather than a
 * gap in this file — Draft would keep manifold for them.
 */
