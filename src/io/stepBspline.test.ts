import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { importStep, tolerance } from "@amalgative/geometry-kernel";
import { STEP_TOLERANCE } from "./stepImport";

/**
 * ⛔⛔ **EVERY STEP FIXTURE DRAFT HAD WAS ANALYTIC.**
 *
 * Censused 2026-09-18: `box-refkernel`, `box-refkernel-inch`, `nist-ftc-06`, `nist-ftc-11`,
 * `sheet-open-shell`, `two-sheets` — **zero `B_SPLINE_SURFACE_WITH_KNOTS` between
 * them**. So the free-form surface path, which is most of what a real STEP file
 * from a mechanical CAD program or a NURBS modeller contains, was exercised by
 * nothing here.
 *
 * ⚠ It came up deciding whether to move the geometry-kernel pin. The kernel had
 * measured a 32x speedup in NURBS point evaluation and a 4.9x import gain on this
 * very file — and Draft could not say whether that reached it, because Draft had
 * no file of that kind to ask.
 *
 * ## ⚠⚠ AND THE ANSWER TURNED ON TOLERANCE, NOT ON THE CORPUS
 *
 * Same file, same kernel, measured here:
 *
 * | tessellation | cost |
 * |---|---|
 * | **0.05 — Draft's own** | **71 ms** |
 * | 0.001 — the benchmark's | 3,412 ms |
 *
 * **A 48x spread from the tolerance alone.** The kernel's benchmark ran at 1e-3;
 * Draft tessellates fifty times coarser, so a gain in per-point evaluation lands
 * on a fraction of the work. *A measurement can be sound and answer for a consumer
 * that does not exist* — the same trap the kernel session caught itself in from the
 * other direction, having benchmarked an API Draft never calls.
 */
const TEXT = readFileSync("fixtures/step/bspline-refkernel.step", "utf8");

describe("⛔ Draft reads a FREE-FORM STEP surface, not only analytic ones", () => {
  /** ⚠ Vacuity: if this stopped being a B-spline file every assertion below is empty. */
  it("⚠ the fixture really is the free-form one", () => {
    expect(TEXT.match(/B_SPLINE_SURFACE_WITH_KNOTS/g) ?? []).toHaveLength(4);
  });

  it("⛔⛔ it imports at Draft's OWN tolerance, and does not refuse", () => {
    const tol = tolerance(STEP_TOLERANCE.modelling, STEP_TOLERANCE.tessellation);
    expect(tol.ok, "Draft's own tolerance pair was refused").toBe(true);
    const r = importStep(TEXT, (tol as { value: unknown }).value as never);
    expect((r as { ok: boolean }).ok, "a B-spline STEP was refused").toBe(true);
  });

  /**
   * ⛔⛔ **RE-PINNED AT THE PIN MOVE TO `6f75b29` (2026-09-24), because the fact
   * it pinned stopped being true.** This asserted "refining the tolerance 50x
   * costs at least 10x the work", as a time ratio. At `6f75b29` it measured 2.7x
   * and failed the gate. Measured through the kernel at BOTH pins (min of 3, one
   * process, the same load):
   *
   * | tessellation | `73ec76e` | `6f75b29` |
   * |---|---|---|
   * | 0.05 | 57 ms, 1,352 triangles | 45 ms, 188 |
   * | 0.001 | 2,412 ms, 97,620 triangles | 80 ms, 1,096 |
   *
   * ⚠ **The 48x spread was not the tolerance's cost. It was the kernel
   * OVER-MEASURING B-spline triangles:** kernel `ab62289` measures a triangle
   * to the NEAREST surface point, and refinement stopped splitting triangles
   * that already met. The worst deviation is now the true distance (0.049999…
   * and 0.000999…, against 0.0497 and 0.00099992 before), and still within.
   *
   * ▶ So the durable claim is the one a drafter sees, and it is TRIANGLES — a
   * count, deterministic, rather than a time under a loaded machine: at both
   * tolerances the part meets, and the finer mesh is a small multiple of the
   * coarse one, not two orders of magnitude. Pinned EXACTLY, so any kernel
   * change to this file's mesh — the over-refinement back, or refinement
   * stopping — goes red here and names the counts it moved.
   */
  it("⚠ refining the tolerance 50x meets it, with a small multiple of the triangles (kernel ab62289)", () => {
    const at = (tess: number) => {
      const t = tolerance(STEP_TOLERANCE.modelling, tess) as { ok: boolean; value?: unknown };
      expect(t.ok).toBe(true);
      const r = importStep(TEXT, t.value as never);
      if (!r.ok) throw new Error(`refused at ${tess}`);
      expect(r.value.report.metRequestedTolerance, `met at ${tess}`).toBe(true);
      return r.value.solids.reduce((a, s) => a + s.mesh.triangles.length, 0);
    };
    const coarse = at(STEP_TOLERANCE.tessellation);
    const fine = at(0.001);
    // Measured at 6f75b29: 188 and 1,096 (5.8x). At 73ec76e: 1,352 and 97,620 (72x).
    expect(coarse).toBe(188);
    expect(fine).toBe(1096);
  }, 120_000);
});
