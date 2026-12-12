import { beforeAll, describe, expect, it } from "vitest";
import { importThreeDm, type ThreeDmLike } from "./threeDmImport";
import type { Entity, EntityId, SplineEntity } from "../engine/scene/entity";

/**
 * ⚠⚠ **THIS SUITE CANNOT TELL YOU THAT DRAFT READS FILES FROM THE 3DM AUTHORING
 * APPLICATION. IT IS NOT AN ORACLE AND THE DISTINCTION IS THE POINT.**
 *
 * The fixtures below are **written by the 3DM library and read by it**: one
 * implementation on both sides. That tests **the mapping into Draft's entities**
 * and nothing else.
 *
 * ⛔⛔ **THIS FILE ONCE SAID "there is not one `.3dm` on this machine — checked".
 * That was true when written and FALSE for the four days that mattered.** Six
 * openNURBS models arrived in `~/Dev/Test files/CAD/mcneel-samples/` on
 * 2026-09-06 and nothing re-ran the check, because *a measured absence is
 * confirmed by every session that does not look — and its whole purpose is to
 * stop people looking.* **A3 was wrong the entire time and these fixtures could
 * not see it**, every one of them having `w = 1`. See
 * `threeDmRealModels.test.ts`, which settles A2–A6 against those files.
 *
 * ⚠ **Any sentence here asserting a fixture does not exist carries the date it
 * was checked, and re-checking it is the first move of whoever reads it next.**
 *
 * ⚠ Contrast `pdfImport.test.ts`, which is an oracle: `pdf-lib` writes and
 * `pdf.js` reads, different authors, genuinely independent. **A disagreement
 * there means something. A disagreement here would mean I typed the fixture
 * wrong.**
 *
 * ## ⚠⚠ THE SINGLE MOST VALUABLE THING THE LIBRARY OFFERS IS UNTESTABLE HERE
 *
 * `isLinear()` / `isArc()` / `tryGetCircle()` tell us what a curve IS before we
 * sample it — an arc arrives as an arc, which is the DWG bulge lesson for free
 * and the reason `.3dm` is worth doing at all.
 *
 * **But a fixture written by the 3DM library reports its curves as the kinds we asked
 * it to write.** Every classification assertion below is therefore true by
 * construction. **It is untested against reality, not covered**, and no amount
 * of adding cases to this file changes that — only a `.3dm` out of the 3DM
 * authoring application does.
 *
 * ## What a real file would be checked against
 *
 * `threeDmImport.ts`'s header carries the numbered assumptions, A1–A6. That
 * list was the test plan for the day a real file arrived — **the day came, and
 * `threeDmRealModels.test.ts` is that plan carried out.** A1 is settled in
 * `threeDmPredicates.test.ts`, A2 and A4–A6 held, **A3 did not.** This suite
 * still passes either way and must not be mistaken for any of it.
 */

let threeDm: ThreeDmLike & Record<string, never>;
let R: any;

beforeAll(async () => {
  const { loadThreeDm } = await import("./threeDmLoader");
  R = await loadThreeDm();
  threeDm = R;
});

let counter = 0;
const nextId = () => `r${++counter}` as EntityId;

/** A document built operator by operator, then round-tripped through bytes. */
function docOf(build: (doc: any, attrs: () => any) => void, layers: string[] = []) {
  const doc = new R.File3dm();
  for (const name of layers) {
    const layer = new R.Layer();
    layer.name = name;
    doc.layers().add(layer);
  }
  build(doc, () => new R.ObjectAttributes());
  return doc.toByteArray() as Uint8Array;
}

const read = (bytes: Uint8Array) => importThreeDm(bytes, nextId, threeDm, "", "unitless");
const typesOf = (r: { entities: Entity[] }) => r.entities.map((e) => e.type);

describe("⚠⚠ A1 — an arc arrives as an arc, and the ORDER of the tests decides it", () => {
  it("a line is a LINE, not the two-point polyline it also answers to", () => {
    /**
     * ⚠ `isPolyline()` is TRUE for a line. Asking it first would turn every
     * straight edge in a model into a polyline — which draws identically and is
     * not the entity the drafter had.
     */
    const r = read(docOf((doc, at) => doc.objects().add(new R.LineCurve([1, 2, 0], [11, 2, 0]), at())));
    expect(typesOf(r)).toEqual(["line"]);
    const line = r.entities[0] as Extract<Entity, { type: "line" }>;
    expect([line.a.x, line.a.y, line.b.x, line.b.y]).toEqual([1, 2, 11, 2]);
  });

  it("a circle is a CIRCLE, not the full-turn arc it also answers to", () => {
    // ⚠ `isArc()` is TRUE for a circle, so `isCircle` must be asked first.
    const r = read(
      docOf((doc, at) => doc.objects().add(R.ArcCurve.createFromCircle(new R.Circle(3)), at())),
    );
    expect(typesOf(r)).toEqual(["circle"]);
    const c = r.entities[0] as Extract<Entity, { type: "circle" }>;
    expect(c.radius).toBeCloseTo(3, 9);
  });

  it("an arc keeps its radius and its two ends", () => {
    const r = read(
      docOf((doc, at) =>
        doc.objects().add(R.ArcCurve.createFromArc(new R.Arc(new R.Circle(5), Math.PI / 2)), at()),
      ),
    );
    expect(typesOf(r)).toEqual(["arc"]);
    const a = r.entities[0] as Extract<Entity, { type: "arc" }>;
    expect(a.radius).toBeCloseTo(5, 9);
    // A quarter turn from +x to +y, taken from the arc's own endpoints.
    expect(a.startAngle).toBeCloseTo(0, 6);
    expect(a.endAngle).toBeCloseTo(Math.PI / 2, 6);
  });

  it("a polyline keeps its vertices", () => {
    const r = read(
      docOf((doc, at) => {
        const pl = new R.Point3dList(3);
        pl.add(0, 0, 0);
        pl.add(1, 1, 0);
        pl.add(2, 0, 0);
        doc.objects().add(new R.PolylineCurve(pl), at());
      }),
    );
    expect(typesOf(r)).toEqual(["polyline"]);
    const p = r.entities[0] as Extract<Entity, { type: "polyline" }>;
    expect(p.vertices.map((v) => [v.x, v.y])).toEqual([
      [0, 0],
      [1, 1],
      [2, 0],
    ]);
    expect(p.closed).toBe(false);
  });

  it("⚠ a CLOSED polyline drops its repeated last point and sets the flag", () => {
    /**
     * A 3DM polyline repeats the first point as the last; Draft's `closed`
     * carries that. Keeping it puts an invisible, selectable zero-length
     * segment in every closed shape a model contains.
     */
    const r = read(
      docOf((doc, at) => {
        const pl = new R.Point3dList(4);
        pl.add(0, 0, 0);
        pl.add(4, 0, 0);
        pl.add(4, 4, 0);
        pl.add(0, 0, 0);
        doc.objects().add(new R.PolylineCurve(pl), at());
      }),
    );
    const p = r.entities[0] as Extract<Entity, { type: "polyline" }>;
    expect(p.closed).toBe(true);
    expect(p.vertices, "the repeated point survived").toHaveLength(3);
  });
});

describe("⚠⚠ A2/A3 — a NURBS curve arrives as a NURBS, exactly", () => {
  const nurbsDoc = () =>
    docOf((doc, at) =>
      doc.objects().add(
        R.NurbsCurve.create(false, 3, [
          [0, 0, 0],
          [1, 2, 0],
          [3, -1, 0],
          [4, 1, 0],
        ]),
        at(),
      ),
    );

  it("keeps degree, control net and weights rather than sampling", () => {
    // §5.8: "when `nurbs` is set, it IS the curve". Draft can hold this exactly,
    // so nothing is approximated and nothing is reported.
    const r = read(nurbsDoc());
    expect(typesOf(r)).toEqual(["spline"]);
    const s = r.entities[0] as SplineEntity;
    expect(s.nurbs, "the curve was flattened into fit points").toBeDefined();
    expect(s.nurbs!.degree).toBe(3);
    expect(s.nurbs!.controls.map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [1, 2],
      [3, -1],
      [4, 1],
    ]);
    expect(r.approximated, "an exactly-representable curve was reported as approximated").toBe(0);
  });

  it("⚠⚠ A2 — the knot vector is EXPANDED to the standard length", () => {
    /**
     * openNURBS gives `degree + n - 1` knots; the standard form is
     * `degree + n + 1`. **A wrong guess here does not fail — it bends every
     * spline near its ends**, which is the error a drafter notices last.
     */
    const s = read(nurbsDoc()).entities[0] as SplineEntity;
    expect(s.nurbs!.knots).toHaveLength(3 + 4 + 1);
    // ⚠ And the duplication is at the ENDS, not the middle.
    const k = s.nurbs!.knots;
    expect(k[0]).toBe(k[1]);
    expect(k[k.length - 1]).toBe(k[k.length - 2]);
  });

  it("⚠⚠ A3 — a rational curve keeps its weights, and a polynomial one has none", () => {
    /**
     * The 3DM authoring application's arcs and circles are RATIONAL: a
     * quarter-circle's middle control point carries w ≈ 0.7071. **A reader that
     * dropped `w` would turn every circle into a plausible-looking wrong
     * shape** — which is why this is asserted on a curve that would otherwise
     * become a `circle` entity.
     */
    const bytes = docOf((doc, at) =>
      doc.objects().add(R.ArcCurve.createFromCircle(new R.Circle(3)).toNurbsCurve(), at()),
    );
    const back = R.File3dm.fromByteArray(bytes);
    const nurbs = back.objects().get(0).geometry();
    const cps = nurbs.points();
    const weights: number[] = [];
    for (let i = 0; i < cps.count; i++) weights.push(cps.get(i)[3]);
    expect(weights.some((w) => Math.abs(w - 1) > 1e-9), "the fixture is not rational").toBe(true);

    // The polynomial control: a degree-3 curve written without weights.
    const plain = read(nurbsDoc()).entities[0] as SplineEntity;
    expect(plain.nurbs!.weights, "a polynomial curve carried weights").toBeUndefined();
  });

  it("⚠ `points` is the SAMPLED CURVE, not the control net", () => {
    /**
     * `makeSpline`'s own comment: nothing reads `points` when `nurbs` is set,
     * but anything reading the stored JSON without knowing about `nurbs` gets a
     * curve from it. **The control net is not that curve** — it does not pass
     * through its own points — so putting it there would hand an older reader a
     * visibly wrong shape while looking like a courtesy.
     */
    const s = read(nurbsDoc()).entities[0] as SplineEntity;
    expect(s.points.length).toBeGreaterThan(s.nurbs!.controls.length);
    expect([s.points[0]!.x, s.points[0]!.y], "the sample does not start on the curve").toEqual([0, 0]);
    const last = s.points[s.points.length - 1]!;
    expect([last.x, last.y]).toEqual([4, 1]);
  });
});

describe("⚠ A4 — Z is dropped and SAID", () => {
  it("flat geometry reports nothing", () => {
    const r = read(docOf((doc, at) => doc.objects().add(new R.LineCurve([0, 0, 0], [1, 1, 0]), at())));
    expect(r.approximated).toBe(0);
  });

  it("⚠⚠ geometry off the Z plane is flattened and counted", () => {
    // ⚠ The assumption most likely to be wrong about a real model, because a
    // 3DM file is usually not flat. The count is what makes it visible.
    const r = read(docOf((doc, at) => doc.objects().add(new R.LineCurve([0, 0, 5], [1, 1, 7]), at())));
    expect(r.entities).toHaveLength(1);
    expect(r.approximated, "a flattened line was not reported").toBe(1);
  });
});

describe("⚠ A5/A6 — layers, and what is reported rather than expanded", () => {
  it("an object lands on the layer its index names", () => {
    const r = read(
      docOf(
        (doc, at) => {
          const a = at();
          a.layerIndex = 1;
          doc.objects().add(new R.LineCurve([0, 0, 0], [1, 0, 0]), a);
        },
        ["Walls", "Grid"],
      ),
    );
    expect(r.layers.map((l) => l.id)).toEqual(["Walls", "Grid"]);
    expect(r.entities[0]!.layerId, "the layer index was ignored").toBe("Grid");
  });

  it("⛔ A6 no longer covers a mesh — it arrives as a mesh body", () => {
    /**
     * ⛔ **This test pinned the refusal**: a mesh was reported under the format's
     * own type name, not expanded, with `unsupported` holding `Mesh × 1`. Since
     * `3DMOUT` writes every solid as a `Mesh`, that refusal was also Draft
     * failing to read its own export (D5). `threeDmMesh.test.ts` is the round
     * trip; this is the smallest case.
     */
    const r = read(
      docOf((doc, at) => {
        const m = new R.Mesh();
        m.vertices().add(0, 0, 0);
        m.vertices().add(1, 0, 0);
        m.vertices().add(0, 1, 0);
        m.faces().addTriFace(0, 1, 2);
        doc.objects().add(m, at());
      }),
    );
    expect(typesOf(r), "the mesh arrived as one body").toEqual(["solid"]);
    expect([...r.unsupported]).toEqual([]);
  });

  it("bytes that are not a .3dm are skipped rather than thrown", () => {
    const r = read(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]));
    expect(r.entities).toHaveLength(0);
    expect([...r.skipped]).toEqual([["file", 1]]);
  });

  it("⚠ CONTROL — a document with several kinds gives one entity each", () => {
    // Without this, every test above could pass on a reader that produced one
    // entity and stopped.
    const r = read(
      docOf((doc, at) => {
        doc.objects().add(new R.LineCurve([0, 0, 0], [1, 0, 0]), at());
        doc.objects().add(R.ArcCurve.createFromCircle(new R.Circle(2)), at());
        const pl = new R.Point3dList(3);
        pl.add(0, 0, 0);
        pl.add(1, 1, 0);
        pl.add(2, 0, 0);
        doc.objects().add(new R.PolylineCurve(pl), at());
      }),
    );
    expect(typesOf(r).sort()).toEqual(["circle", "line", "polyline"]);
  });
});

/**
 * ⛔⛔ **A RATIONAL BÉZIER MUST NOT COME BACK AS AN ARC.**
 *
 * `threeDmPredicates.test.ts` pins the LIBRARY behaviour — bare `isArc()`
 * claims any single-span rational Bézier is an arc. **This pins the READER's
 * behaviour**, which is the thing a drafter actually meets, and it is the only
 * test that names it end to end.
 *
 * ⚠ Found while building `threeDmExport.ts`: a deliberately non-circular
 * rational curve was written, read back, and arrived as a circle of radius
 * 5.729 that the curve's own points miss by more than half that radius — drawn
 * cleanly, in no loss channel.
 *
 * ⚠⚠ **`isArc` and `tryGetArc` are INDEPENDENTLY sufficient here** — measured by
 * mutation: reverting either one alone leaves this passing, because the other
 * still refuses. That redundancy is deliberate and worth keeping; this test dies
 * when **both** go, which is the state the defect actually shipped in.
 */
describe("⛔ a rational Bézier is not an arc", () => {
  it("imports as a curve, not as a circle of the wrong radius", async () => {
    const { loadThreeDm } = await import("./threeDmLoader");
    const threeDm = await loadThreeDm();
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const R = threeDm as any;

    const controls = [[0, 0, 0], [2, 9, 0], [7, -4, 0], [11, 3, 0]];
    const weights = [1, 2.5, 0.4, 1];
    const curve = R.NurbsCurve.create(false, 3, controls);
    const cps = curve.points();
    cps.makeRational();
    for (let i = 0; i < controls.length; i++) {
      const w = weights[i]!;
      cps.set(i, [controls[i]![0]! * w, controls[i]![1]! * w, 0, w]);
    }
    const knots = [0, 0, 0, 1, 1, 1];
    for (let i = 0; i < knots.length; i++) curve.knots().set(i, knots[i]);

    const doc = new R.File3dm();
    doc.objects().addCurve(curve, null);
    let n = 0;
    const result = importThreeDm(
      new Uint8Array(doc.toByteArray()),
      () => `b${++n}` as EntityId,
      threeDm,
      "",
      "unitless",
    );

    expect(result.entities).toHaveLength(1);
    const e = result.entities[0]!;
    expect(e.type, "a non-circular rational curve arrived as an arc").not.toBe("arc");
    expect(e.type).not.toBe("circle");
    expect(e.type).toBe("spline");
  });
});
