import { beforeAll, describe, expect, it } from "vitest";

/**
 * ⚠⚠ **A1, ESTABLISHED — the one assumption in `threeDmImport.ts` that does
 * NOT need a file from the 3DM authoring application.**
 *
 * A1 says the classification order decides the entity, because the 3DM
 * library's predicates are **not disjoint**. That is a fact about the LIBRARY's
 * predicates, not about what the 3DM authoring application writes — so it can
 * be settled here, and it is settled here. **A2 through A6 needed a real model
 * and now have one** — six openNURBS models, and `threeDmRealModels.test.ts`
 * settles all five against them. ⛔ A3 was WRONG: openNURBS stores control
 * points weighted.
 *
 * ## ⚠ Why this is not the trap the fixture header warns about
 *
 * `threeDmImport.test.ts` cannot test classification honestly, because a
 * fixture written by the 3DM library reports its curves as the kinds we asked it to
 * write. **This file does not test classification** — it asks every predicate of
 * every curve kind and records what comes back. **The overlaps are the result**,
 * and an overlap is a property of the library that no file can flatter.
 *
 * ## THE MATRIX, as measured
 *
 * ```
 *                            Linear  Polyline  Arc    Circle  Ellipse  closed  deg
 * LineCurve                  true    TRUE      false  false   false    false   1
 * PolylineCurve 3pt          false   true      false  false   false    false   1
 * PolylineCurve 2pt          TRUE    TRUE      false  false   false    false   1
 * PolylineCurve closed       false   true      false  false   false    true    1
 * ArcCurve quarter           false   false     true   false   TRUE     false   2
 * ArcCurve full circle       false   false     TRUE   true    TRUE     true    2
 * NurbsCurve deg 3           false   false     false  false   false    false   3
 * NurbsCurve deg 1           false   TRUE      false  false   false    false   1
 * NurbsCurve deg 2 straight  TRUE    TRUE      false  false   false    false   2
 * circle -> toNurbsCurve     false   false     TRUE   true    TRUE     true    2
 * arc    -> toNurbsCurve     false   false     true   false   TRUE     false   2
 * ```
 *
 * ⚠⚠ **THREE OVERLAPS DECIDE THREE ENTITY TYPES**, and each wrong order
 * produces geometry that draws correctly and is the wrong thing:
 *
 * - **A line answers `isPolyline()`** — ask it first and every straight edge in
 *   a model becomes a two-point polyline.
 * - **A circle answers `isArc()`** — ask it first and every circle becomes a
 *   full-turn arc.
 * - ⚠⚠ **AN ARC ANSWERS `isEllipse()`, AND SO DOES A CIRCLE.** This reader does
 *   not ask `isEllipse` at all, so nothing is wrong today — **but an ellipse
 *   branch added anywhere above the arc branch would turn every arc and every
 *   circle in every 3DM model into an ellipse.** That is the finding this file
 *   exists to leave behind.
 *
 * ⚠ **Classification is GEOMETRIC, not by record type**, which is the pleasant
 * half: a degree-2 NURBS that happens to be straight answers `isLinear()`, and a
 * degree-1 NURBS answers `isPolyline()`. **A circle still answers `isCircle()`
 * after `toNurbsCurve()`** — so the reader's last-resort NURBS branch cannot
 * swallow a shape the earlier branches should have caught.
 */

interface Curve {
  isLinear(): boolean;
  isPolyline(): boolean;
  isArc(): boolean;
  isCircle(): boolean;
  isEllipse(): boolean;
  isClosed: boolean;
  degree: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
let R: any;

beforeAll(async () => {
  const { loadThreeDm } = await import("./threeDmLoader");
  R = await loadThreeDm();
});

const points = (pts: number[][]) => {
  const list = new R.Point3dList(pts.length);
  for (const p of pts) list.add(p[0], p[1], p[2]);
  return list;
};

/** ⚠ The order `threeDmImport.ts` asks them in. Changing it changes entities. */
const ORDER = ["isLinear", "isCircle", "isArc", "isPolyline"] as const;

const classify = (c: Curve): string =>
  ORDER.find((p) => (c as unknown as Record<string, () => boolean>)[p]()) ?? "nurbs";

describe("⚠⚠ A1 — the 3DM library's curve predicates are not disjoint", () => {
  it("⚠⚠ a LINE also answers isPolyline — order decides which entity it becomes", () => {
    const line: Curve = new R.LineCurve([0, 0, 0], [10, 0, 0]);
    expect(line.isLinear()).toBe(true);
    expect(line.isPolyline(), "asking isPolyline first would make every edge a polyline").toBe(true);
    expect(classify(line)).toBe("isLinear");
  });

  it("⚠⚠ a CIRCLE also answers isArc — order decides again", () => {
    const circle: Curve = R.ArcCurve.createFromCircle(new R.Circle(3));
    expect(circle.isCircle()).toBe(true);
    expect(circle.isArc(), "asking isArc first would make every circle a full-turn arc").toBe(true);
    expect(classify(circle)).toBe("isCircle");
  });

  it("⚠⚠ AN ARC ANSWERS isEllipse — the trap for whoever adds an ellipse branch", () => {
    /**
     * Nothing is wrong today: this reader never asks `isEllipse`. **But an
     * ellipse branch added above the arc branch would turn every arc and every
     * circle in every 3DM model into an ellipse** — geometry that draws
     * correctly and is the wrong thing, which is A1's whole failure mode.
     */
    const arc: Curve = R.ArcCurve.createFromArc(new R.Arc(new R.Circle(5), Math.PI / 2));
    const circle: Curve = R.ArcCurve.createFromCircle(new R.Circle(3));
    expect(arc.isEllipse(), "if this is false, the warning above can be deleted").toBe(true);
    expect(circle.isEllipse()).toBe(true);
    expect(ORDER as readonly string[], "an ellipse test entered the order — read this test").not.toContain(
      "isEllipse",
    );
  });

  it("⚠ a two-point POLYLINE is a line, and that is right", () => {
    const two: Curve = new R.PolylineCurve(points([[0, 0, 0], [5, 5, 0]]));
    expect(two.isLinear()).toBe(true);
    expect(classify(two)).toBe("isLinear");
  });

  it("⚠ a three-point polyline is NOT linear — the control for the test above", () => {
    // Without this, "a polyline classifies as a line" would look like a bug in
    // the order rather than a true statement about two points.
    const three: Curve = new R.PolylineCurve(points([[0, 0, 0], [1, 1, 0], [2, 0, 0]]));
    expect(three.isLinear()).toBe(false);
    expect(classify(three)).toBe("isPolyline");
  });

  it("⚠⚠ classification is GEOMETRIC, not by record type", () => {
    /**
     * A degree-2 NURBS that happens to be straight answers `isLinear`, and a
     * degree-1 NURBS answers `isPolyline`. **So a 3DM model's `NurbsCurve`
     * records do not all become splines**, which is the good half of A1 and the
     * reason an arc arrives as an arc.
     */
    const straight: Curve = R.NurbsCurve.create(false, 2, [[0, 0, 0], [1, 0, 0], [2, 0, 0]]);
    expect([straight.degree, straight.isLinear()]).toEqual([2, true]);
    expect(classify(straight)).toBe("isLinear");

    const degreeOne: Curve = R.NurbsCurve.create(false, 1, [[0, 0, 0], [1, 1, 0], [2, 0, 0]]);
    expect(classify(degreeOne)).toBe("isPolyline");

    // ⚠ CONTROL: a genuine degree-3 curve is none of them and reaches the
    // NURBS branch, or the three tests above would prove nothing.
    const curved: Curve = R.NurbsCurve.create(false, 3, [[0, 0, 0], [1, 2, 0], [3, -1, 0], [4, 1, 0]]);
    expect(classify(curved)).toBe("nurbs");
  });

  it("⚠⚠ a circle SURVIVES toNurbsCurve — the last-resort branch cannot swallow it", () => {
    /**
     * `threeDmImport.ts` calls `toNurbsCurve()` only after every predicate has
     * been asked. This is why that is safe rather than merely ordered: the
     * converted curve still answers `isCircle`, so a reader that reached the
     * NURBS branch first would be discarding an answer that was still there.
     */
    const asNurbs: Curve = R.ArcCurve.createFromCircle(new R.Circle(3)).toNurbsCurve();
    expect(asNurbs.isCircle()).toBe(true);
    expect(classify(asNurbs)).toBe("isCircle");
  });

  it("⚠ a closed polyline reports isClosed, which is where Draft's flag comes from", () => {
    const closed: Curve = new R.PolylineCurve(points([[0, 0, 0], [4, 0, 0], [4, 4, 0], [0, 0, 0]]));
    expect(closed.isClosed).toBe(true);
    const open: Curve = new R.PolylineCurve(points([[0, 0, 0], [1, 1, 0], [2, 0, 0]]));
    expect(open.isClosed, "the control — an open run must not report closed").toBe(false);
  });
});

/**
 * ⛔⛔ **A BARE PREDICATE CALL IS A FALSE POSITIVE, AND THE MATRIX ABOVE COULD
 * NOT SEE IT.**
 *
 * Every fixture in the matrix is a non-rational curve or a genuine conic, and
 * **the defect only appears on a single-span RATIONAL Bézier** — so the matrix
 * was right about every row it had and blind to the row it did not.
 *
 * ⚠⚠ `isArc()` and `isEllipse()` are declared in `rhino3dm.d.ts` with **no
 * parameter** while the shipped binding takes a tolerance. Called bare it
 * arrives as `undefined`, and the answer is `true` for any rational Bézier
 * whatever its shape. Found while building `threeDmExport.ts`: a round trip of
 * a deliberately non-circular rational curve came back as an ARC.
 */
describe("⛔ the shape predicates need their tolerance", () => {
  /** A rational cubic Bézier that is emphatically not a circle. */
  const notAnArc = (): Curve => {
    const controls = [[0, 0, 0], [2, 9, 0], [7, -4, 0], [11, 3, 0]];
    const weights = [1, 2.5, 0.4, 1];
    const c = R.NurbsCurve.create(false, 3, controls);
    const pts = c.points();
    pts.makeRational();
    for (let i = 0; i < controls.length; i++) {
      const w = weights[i]!;
      pts.set(i, [controls[i]![0]! * w, controls[i]![1]! * w, 0, w]);
    }
    const knots = [0, 0, 0, 1, 1, 1];
    for (let i = 0; i < knots.length; i++) c.knots().set(i, knots[i]);
    return c;
  };

  it("⛔⛔ isArc() called BARE claims a wildly non-circular curve is an arc", () => {
    const c = notAnArc() as unknown as { isArc(t?: number): boolean; tryGetArc(t?: number): { center: number[]; radius: number } | null; pointAt(t: number): number[]; domain: number[] };
    // The defect itself, pinned. If this ever goes false the binding was fixed
    // upstream and the tolerance below becomes belt-and-braces rather than
    // load-bearing — which is worth knowing rather than discovering.
    expect(c.isArc(), "bare isArc no longer false-positives — re-read CLASSIFY_TOLERANCE").toBe(true);

    // ⚠ And it is not a near miss. The arc openNURBS hands back has a radius the
    // curve's own points miss by more than half that radius.
    const arc = c.tryGetArc()!;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i <= 40; i++) {
      const p = c.pointAt(c.domain[0]! + ((c.domain[1]! - c.domain[0]!) * i) / 40);
      const d = Math.hypot(p[0]! - arc.center[0]!, p[1]! - arc.center[1]!);
      min = Math.min(min, d);
      max = Math.max(max, d);
    }
    expect(max - min, "a genuine arc has zero spread; this is the error that would ship").toBeGreaterThan(1);
  });

  it("⚠⚠ a tolerance rejects the impostor and still admits a genuine arc", () => {
    const impostor = notAnArc() as unknown as { isArc(t: number): boolean };
    expect(impostor.isArc(1e-6)).toBe(false);

    // The control, and it is the half that matters: the fix must not cost us
    // the arcs the reader is supposed to find.
    const genuine = R.ArcCurve.createFromArc(new R.Arc(new R.Circle(5), Math.PI / 2)).toNurbsCurve();
    expect(genuine.isArc(1e-6), "the fix rejected a real arc — the tolerance is too tight").toBe(true);
    expect(R.ArcCurve.createFromCircle(new R.Circle(3)).isCircle(1e-6)).toBe(true);
  });
});
