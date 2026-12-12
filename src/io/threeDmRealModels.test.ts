import { beforeAll, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importThreeDm, type ThreeDmLike } from "./threeDmImport";
import { bsplinePointAt } from "../engine/geometry/bspline";
import type { EntityId } from "../engine/scene/entity";
import { corpusPath, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ **A2–A6 SETTLED AGAINST FILES THE 3DM AUTHORING APPLICATION WROTE — and
 * A3 was WRONG.**
 *
 * `threeDmImport.ts` carries six numbered assumptions. A1 was settled without a
 * file. **A2–A6 were recorded as needing a real model and stayed open for four
 * days after one arrived**: six openNURBS example models landed in
 * `~/Dev/Test files/CAD/mcneel-samples/` on 2026-09-06, while
 * `threeDmImport.test.ts` still said *"there is not one `.3dm` on this machine
 * — checked"*. Nothing re-ran the check.
 *
 * ## ⚠⚠ WHAT THIS FILE DOES AND DOES NOT ESTABLISH
 *
 * The 3DM library is still on both sides of the PARSE, so this is **not** an
 * oracle for whether openNURBS reads `.3dm` correctly — no independent
 * implementation is present. What changes is that **the geometry was authored
 * by the 3DM authoring application** instead of by a test, and A2–A6 are
 * assumptions about *that application's output*.
 *
 * ⚠ That distinction is the whole reason the sibling file's fixtures could not
 * find A3: they are written by the 3DM library from values the test chose, and
 * every one of them chose `w = 1`, where the defect below is arithmetically
 * invisible.
 */
const CORPUS = corpusPath("mcneel-samples/");
const FILES = [
  "v6_rhino_logo.3dm",
  "v7_my_brep.3dm",
  "v7_my_curves.3dm",
  "v7_my_surfaces.3dm",
  "v7_my_trimmed_surface.3dm",
  "v8_caps_and_joins.3dm",
] as const;

const bytesOf = (name: string): Uint8Array => new Uint8Array(readFileSync(CORPUS + name));
const ids = (): (() => EntityId) => {
  let n = 0;
  return () => `e${++n}` as EntityId;
};

/**
 * ⚠⚠ **The skip is made to prove the absence.** A directory that exists holding
 * SOME of the six is a rename or a partial copy, not an absence, and it fails
 * here rather than quietly shrinking the run — the same seal the DWG corpus
 * gates carry.
 */
it("⚠⚠ the sample set is all six or none — a partial directory is a rename", () => {
  if (!existsSync(CORPUS)) return;
  const missing = FILES.filter((f) => !existsSync(CORPUS + f));
  expect(missing, `${CORPUS} exists but is missing ${missing.join(", ")}`).toEqual([]);
});

withPrivate([CORPUS]).describe("⛔ A2–A6 against the 3DM authoring application's own sample models", () => {
  let threeDm: ThreeDmLike;
  beforeAll(async () => {
    const { loadThreeDm } = await import("./threeDmLoader");
    threeDm = await loadThreeDm();
  }, 120_000);

  /**
   * ⛔⛔ **A3 — openNURBS stores control points WEIGHTED, `[wx, wy, wz, w]`.**
   *
   * `v7_my_curves.3dm` holds a circle of radius 3 centred at `(1, 2, -1.5)`,
   * lying FLAT: every control point is at z = -1.5. Two independent quantities
   * say the stored values are pre-multiplied, and neither is a tolerance call.
   */
  it("⛔⛔ a real authored circle proves control points are pre-multiplied by w", () => {
    const file = threeDm.File3dm.fromByteArray(bytesOf("v7_my_curves.3dm"));
    expect(file, "v7_my_curves.3dm did not parse").not.toBeNull();
    const objs = file!.objects();

    let found = 0;
    for (let i = 0; i < objs.count; i++) {
      const g = objs.get(i).geometry() as {
        isCircle?: () => boolean;
        tryGetArc?: () => { radius: number; center: number[] } | null;
        toNurbsCurve?: () => { points(): { count: number; get(j: number): number[] } } | null;
      };
      if (!g.isCircle?.()) continue;
      const arc = g.tryGetArc?.();
      const n = g.toNurbsCurve?.();
      if (!arc || !n) continue;
      found++;
      const cps = n.points();
      const rawZ = new Set<number>();
      const rawD: number[] = [];
      const divD: number[] = [];
      for (let j = 0; j < cps.count; j++) {
        const cp = cps.get(j);
        const w = cp[3] ?? 1;
        // ⚠ FIRST QUANTITY: the circle is flat, so z/w must be its plane for
        // EVERY control point. The undivided z is not.
        expect(cp[2]! / w).toBeCloseTo(arc.center[2]!, 9);
        rawZ.add(Number(cp[2]!.toFixed(6)));
        if (Math.abs(w - 1) < 1e-12) continue;
        rawD.push(Math.hypot(cp[0]! - arc.center[0]!, cp[1]! - arc.center[1]!));
        divD.push(Math.hypot(cp[0]! / w - arc.center[0]!, cp[1]! / w - arc.center[1]!));
      }
      // The undivided points do NOT share the plane — so the check above has teeth.
      expect(rawZ.size, "every raw z equal would mean w=1 throughout and prove nothing").toBe(2);

      /**
       * ⚠ SECOND QUANTITY, independent of the first: a rational circle's corner
       * control points are all at `r·√2` from the centre. Divided they are;
       * undivided they land at four DIFFERENT distances, because
       * pre-multiplication scales about the ORIGIN and not about the centre.
       */
      expect(divD.length).toBe(4);
      for (const d of divD) expect(d).toBeCloseTo(arc.radius * Math.SQRT2, 9);
      expect(new Set(rawD.map((d) => d.toFixed(6))).size, "undivided corners should disagree").toBe(4);
    }
    expect(found, "no circle in v7_my_curves.3dm — the fixture changed").toBeGreaterThan(0);
  }, 60_000);

  /**
   * ⛔⛔ **The defect A3 caused, end to end through the real reader.**
   *
   * A circle never reaches the NURBS branch — `isCircle()` catches it first — so
   * the branch that mishandled weights is reached by a rational curve that is
   * NOT a line, polyline, arc or circle. **An ellipse is exactly that**, and
   * the 3DM library answers `isEllipse()` FALSE for it, so it falls through to
   * NURBS.
   *
   * ⚠ **What is the authoring application's and what is mine, stated exactly:**
   * the degree, the knot vector, the weights and the rational structure are the
   * authoring application's own, read from `v7_my_curves.3dm`. Mine is one
   * affine map — x doubled — which preserves rationality and turns the circle
   * into an ellipse of semi-axes 6 and 3.
   * **The weights, which are what this case is about, are untouched.**
   */
  it("⛔⛔ a rational curve imports ON its true shape, not sagging toward the origin", () => {
    const R = threeDm as unknown as {
      File3dm: { fromByteArray(b: Uint8Array): unknown; new (): unknown };
    };
    const src = threeDm.File3dm.fromByteArray(bytesOf("v7_my_curves.3dm"))!;
    const objs = src.objects();
    let nc: {
      points(): { count: number; get(j: number): number[]; set(j: number, v: number[]): void };
    } | null = null;
    for (let i = 0; i < objs.count; i++) {
      const g = objs.get(i).geometry() as {
        isCircle?: () => boolean;
        toNurbsCurve?: () => typeof nc;
      };
      if (g.isCircle?.()) {
        nc = g.toNurbsCurve?.() ?? null;
        break;
      }
    }
    expect(nc, "no circle to build an ellipse from").not.toBeNull();
    const cps = nc!.points();
    for (let j = 0; j < cps.count; j++) {
      const [x, y, z, w] = cps.get(j) as [number, number, number, number];
      cps.set(j, [x * 2, y, z, w]);
    }
    const out = new (R.File3dm as new () => {
      objects(): { addCurve(c: unknown, a: unknown): void };
      toByteArray(): Uint8Array;
    })();
    out.objects().addCurve(nc, null);

    const r = importThreeDm(new Uint8Array(out.toByteArray()), ids(), threeDm, "", "unitless");
    expect(r.entities.map((e) => e.type), "the ellipse must reach the NURBS branch").toEqual([
      "spline",
    ]);
    const sp = r.entities[0] as { nurbs?: { degree: number; controls: { x: number; y: number }[]; knots: number[]; weights?: number[] } };
    const nu = sp.nurbs;
    expect(nu, "a rational curve must be stored as nurbs").toBeDefined();
    expect(nu!.weights, "the weights themselves were always read correctly").toBeDefined();

    /**
     * The ellipse is centred at `(2, 2)` with semi-axes 6 and 3, so a point on
     * it has `hypot((x-2)/6, (y-2)/3) === 1`. **Before the fix this read 1.0000
     * at the w = 1 control points and 0.7432 / 0.8044 between them** — a curve
     * that touches its own shape four times and sags by up to a quarter
     * everywhere else, which is the shape of error a drafter trusts.
     */
    const lo = nu!.knots[nu!.degree]!;
    const hi = nu!.knots[nu!.knots.length - 1 - nu!.degree]!;
    let checked = 0;
    for (let k = 0; k <= 32; k++) {
      const p = bsplinePointAt(
        { degree: nu!.degree, controls: nu!.controls, knots: nu!.knots, weights: nu!.weights },
        lo + ((hi - lo) * k) / 32,
      );
      expect(Math.hypot((p.x - 2) / 6, (p.y - 2) / 3)).toBeCloseTo(1, 9);
      checked++;
    }
    expect(checked).toBe(33);
  }, 60_000);

  /**
   * ⛔ **The same fix, guarded a SECOND way — on the stored control net rather
   * than on the evaluated curve.**
   *
   * ⚠ The case above is the only thing that fails if the weight division is
   * removed, and *a guarantee that lives in one `it()` disappears the day
   * somebody skips it*. This asserts the corner control points directly, so the
   * two guards share the fix but not a mechanism: one reads what was STORED, the
   * other reads what the curve EVALUATES to.
   *
   * The ellipse spans x ∈ [-4, 8], y ∈ [-1, 5], so its rational corner control
   * points are the corners of that box. Undivided they land at `w ×` those, i.e.
   * `(5.657, 3.536)` for the first — inside the shape rather than outside it.
   */
  it("⛔ the rational corner control points are the ellipse's box corners", () => {
    const R = threeDm as unknown as { File3dm: { new (): unknown } };
    const src = threeDm.File3dm.fromByteArray(bytesOf("v7_my_curves.3dm"))!;
    const objs = src.objects();
    let nc: { points(): { count: number; get(j: number): number[]; set(j: number, v: number[]): void } } | null = null;
    for (let i = 0; i < objs.count; i++) {
      const g = objs.get(i).geometry() as { isCircle?: () => boolean; toNurbsCurve?: () => typeof nc };
      if (g.isCircle?.()) {
        nc = g.toNurbsCurve?.() ?? null;
        break;
      }
    }
    const cps = nc!.points();
    for (let j = 0; j < cps.count; j++) {
      const [x, y, z, w] = cps.get(j) as [number, number, number, number];
      cps.set(j, [x * 2, y, z, w]);
    }
    const out = new (R.File3dm as new () => {
      objects(): { addCurve(c: unknown, a: unknown): void };
      toByteArray(): Uint8Array;
    })();
    out.objects().addCurve(nc, null);

    const r = importThreeDm(new Uint8Array(out.toByteArray()), ids(), threeDm, "", "unitless");
    const nu = (r.entities[0] as { nurbs?: { controls: { x: number; y: number }[]; weights?: number[] } }).nurbs!;
    const corners = nu.controls
      .map((p, i) => ({ p, w: nu.weights![i]! }))
      .filter((c) => Math.abs(c.w - 1) > 1e-12)
      .map((c) => [Number(c.p.x.toFixed(6)), Number(c.p.y.toFixed(6))]);
    expect(corners).toEqual([
      [8, 5],
      [-4, 5],
      [-4, -1],
      [8, -1],
    ]);
  }, 60_000);

  /**
   * ⚠⚠ **A2 — the knot vector is the REDUCED form, `degree + n - 1`.** Confirmed
   * on every NURBS curve the 3DM authoring application wrote across the sample
   * set, and the reader's expansion restores the standard `degree + n + 1`.
   */
  it("⚠⚠ A2 — every authored NURBS curve gives the reduced knot vector", () => {
    let seen = 0;
    for (const name of ["v7_my_curves.3dm", "v8_caps_and_joins.3dm"]) {
      const file = threeDm.File3dm.fromByteArray(bytesOf(name))!;
      const objs = file.objects();
      for (let i = 0; i < objs.count; i++) {
        const g = objs.get(i).geometry() as {
          toNurbsCurve?: () => {
            degree: number;
            points(): { count: number };
            knots(): { count: number };
          } | null;
        };
        let n: ReturnType<NonNullable<typeof g.toNurbsCurve>> = null;
        try {
          n = g.toNurbsCurve?.() ?? null;
        } catch {
          continue;
        }
        if (!n) continue;
        seen++;
        expect(n.knots().count, `${name} obj${i}: degree ${n.degree}, ${n.points().count} controls`).toBe(
          n.degree + n.points().count - 1,
        );
      }
    }
    expect(seen, "no NURBS curve found — the sample set changed").toBeGreaterThanOrEqual(7);
  }, 60_000);

  /**
   * ⚠⚠ **A4 — Z is dropped and REPORTED.** The assumption's own note said this
   * was *"the assumption most likely to be wrong about a real model, because a
   * 3DM file is usually not flat"*. It is right on both halves: **all four
   * curves in `v7_my_curves.3dm` are off the world plane and all four are
   * counted**, while a genuinely flat model counts none.
   */
  it("⚠⚠ A4 — a real authored model is not flat, and every flattened curve is counted", () => {
    const curves = importThreeDm(bytesOf("v7_my_curves.3dm"), ids(), threeDm, "", "unitless");
    expect(curves.entities.length).toBe(4);
    expect(curves.approximated, "every curve in this model is off z=0").toBe(4);

    const flat = importThreeDm(bytesOf("v8_caps_and_joins.3dm"), ids(), threeDm, "", "unitless");
    expect(flat.entities.length).toBe(3);
    expect(flat.approximated, "this model IS flat — a counter that always fires proves nothing").toBe(0);
  }, 60_000);

  /**
   * ⚠ **A5 — layers resolve by index to the file's own names.**
   *
   * ⚠⚠ **Nesting is tested on models the 3DM library writes**
   * (`threeDmLayerProps.test.ts`), and no file in this sample set nests a
   * layer — so the half no witness has answered is still a TRIPWIRE: the day
   * a nested sample arrives this case fails and says so.
   *
   * ⛔ **The tripwire this replaced could never fire.** It scanned each layer's
   * `name` for `::`, and `name` is the LEAF — measured: a child of `Parent`
   * named `Child` reads `name: "Child"`, `fullPath: "Parent::Child"`. It asks
   * the raw `parentLayerId` now, through the library rather than through the
   * reader. ⚠ Raw only, and on purpose: importing all six models a second
   * time to ask the reader as well took this case past its timeout, and the
   * reader's `parent` is what `threeDmLayerProps.test.ts` tests.
   */
  it("⚠ A5 — layer indices resolve, and no sample model nests a layer", () => {
    const r = importThreeDm(bytesOf("v7_my_curves.3dm"), ids(), threeDm, "", "unitless");
    expect(r.layers.map((l) => l.id)).toEqual([
      "Layer 01",
      "line layer",
      "green NURBS wiggle",
      "blue circles",
    ]);

    const NIL = "00000000-0000-0000-0000-000000000000";
    const nested: string[] = [];
    for (const f of FILES) {
      const table = threeDm.File3dm.fromByteArray(bytesOf(f))!.layers();
      for (let i = 0; i < table.count; i++) {
        const l = table.get(i) as { name: string; parentLayerId?: string } | null;
        expect(l?.parentLayerId, `${f}: the binding stopped reporting parentLayerId`).toBeTypeOf("string");
        if (l?.parentLayerId !== NIL) nested.push(`${f}: ${l?.name}`);
      }
    }
    expect(
      nested,
      "a nested layer arrived — A5's unwitnessed half is now testable against an authored file, so test it",
    ).toEqual([]);
  }, 120_000);

  /**
   * ⛔ **A6 — one object is one entity.** Every object is accounted for exactly
   * once: drawn, or named in `unsupported`. PM expected a joined brep to be the
   * counterexample; it is not — a joined brep is still ONE object, reported once.
   *
   * ⚠ Since 2026-09-23 a Brep is DRAWN — one solid or one surface — or refused
   * with a reason in `breps.refused`, which is counted here with `unsupported`:
   * a third place an object can go is a third place it could be lost from.
   */
  it("⛔ A6 — every object is drawn once or refused once, never lost", () => {
    for (const name of FILES) {
      const file = threeDm.File3dm.fromByteArray(bytesOf(name))!;
      const objects = file.objects().count;
      const r = importThreeDm(bytesOf(name), ids(), threeDm, "", "unitless");
      let refused = [...r.unsupported.values()].reduce((a, b) => a + b, 0);
      for (const byType of r.breps.refused.values()) for (const n of byType.values()) refused += n;
      const skipped = [...r.skipped.values()].reduce((a, b) => a + b, 0);
      expect(r.entities.length + refused + skipped, `${name}: ${objects} objects in the file`).toBe(
        objects,
      );
    }
  }, 120_000);

  /**
   * ⚠⚠ **The instrument check, and it runs FIRST in spirit:** `v7_my_brep.3dm`
   * is the file the drive session drove to find that a refusing import named
   * nothing. If this harness cannot reproduce that known result, nothing else
   * measured here is worth reading.
   *
   * ⚠ **The known result CHANGED on 2026-09-23**, and on purpose: this pinned
   * `entities: []` and `Brep (1)` for as long as every Brep was refused. It now
   * pins the file's one Brep arriving as one closed solid of six faces, with
   * nothing left in the census — `threeDmBrepCorpus.test.ts` checks what that
   * solid IS against an oracle.
   */
  it("⚠⚠ INSTRUMENT — the known brep result reproduces", () => {
    const r = importThreeDm(bytesOf("v7_my_brep.3dm"), ids(), threeDm, "", "unitless");
    expect(r.entities.map((e) => e.type)).toEqual(["solid"]);
    expect([...r.unsupported]).toEqual([]);
    expect(r.breps).toMatchObject({ placed: 1, faces: 6, fromFileMesh: 0 });
  }, 60_000);
});
