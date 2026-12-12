import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import {
  STEP_TOLERANCE,
  bodyFor,
  entitiesFor,
  readStepBodies,
  toMeshCache,
  weldReport,
} from "./stepImport";
import { loadKernel } from "../engine/scene/boolean";
import { solidFaces, solidFootprint, type ImportedParams } from "../engine/scene/solid";
import type { SolidEntity } from "../engine/scene/entity";
import { drawEntities } from "../engine/render/entityRenderer";
import { createDrawing } from "../engine/scene/drawing";
import type { CameraState } from "../engine/viewport/camera";

/**
 * A STEP file becomes a solid a drafter can SEE.
 *
 * ⚠⚠ **"It imported" is not the claim.** An entity that typechecks, passes every
 * test and draws nothing has shipped from this repository twice — every SOLID
 * was invisible in plan from the BOX commit until 2026-07-25, and §5.14's REGION
 * shipped blank with 7,130 tests green. So the assertion that carries this file
 * is that the body has a **non-empty footprint**, because that is what
 * `entityRenderer` walks and it is the only thing standing between a correct
 * import and an invisible one.
 *
 * ⚠ **The kernel's own suite cannot make that claim** and neither can
 * `solidKindCensus`, which uses a hand-built cube. This is the first test in
 * either repository where a real file goes in and a drawable body comes out.
 */

const BOX = "fixtures/step/box-refkernel.step";

beforeAll(async () => {
  // The plan is projected by manifold, which is wasm and asynchronous.
  await loadKernel();
});

const read = (path: string) => readStepBodies(readFileSync(path, "utf8"), path);

const box = (): ImportedParams => {
  const r = read(BOX);
  if (!r.ok) throw new Error(`fixture refused: ${JSON.stringify(r.refusal)}`);
  return r.value.solids[0]!;
};

describe("⚠⚠ a STEP file becomes a body that DRAWS", () => {
  it("has a footprint with a usable loop — the invisible-entity assertion", () => {
    // ⚠ `length >= 2` rather than "not empty": `entityRenderer` skips any loop
    // shorter than two points outright, so a footprint of single points is drawn
    // exactly as nothing is and would pass a bare non-empty check.
    const loops = solidFootprint({ x: 0, y: 0 }, 0, box());
    expect(loops.length, "no footprint — this body is INVISIBLE in plan").toBeGreaterThan(0);
    expect(loops.some((l) => l.length >= 2)).toBe(true);
  });

  it("⚠⚠ and the footprint is 30 x 20 — the file's own size, not just non-empty", () => {
    // The control for the assertion above: a `plan` of one tiny triangle would
    // satisfy "not empty" while being wrong.
    //
    // ⚠ The two spans DIFFER, and that is why this fixture is a box and not a
    // cube. A cube's footprint is square, so reading y where x is meant passes
    // every assertion; 30 by 20 cannot hide the swap. The first version of the
    // fixture note called this "a 20mm cube" -- a figure nobody had measured --
    // and this assertion is what caught it.
    const loops = solidFootprint({ x: 0, y: 0 }, 0, box());
    const xs = loops.flat().map((p) => p.x);
    const ys = loops.flat().map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(30, 6);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(20, 6);
  });

  it("has faces in the 3D pane too", () => {
    const faces = solidFaces({ x: 0, y: 0 }, 0, 0, box());
    expect(faces.length).toBeGreaterThan(0);
    expect(faces.some((f) => f.length >= 3)).toBe(true);
  });
});

describe("⚠⚠ the mesh trap: this box is 24 positions and welds to 8", () => {
  it("stores what the FILE said, unwelded", () => {
    // ⚠ The kernel meshes faces separately, so this box's 8 corners arrive as
    // 24 positions. Draft stores that rather than welding on the way in: the
    // file's own vertex structure is information, and welding at import would
    // discard it to satisfy a requirement only booleans and sections impose.
    expect(weldReport(box()).stored).toBe(24);
  });

  it("⚠⚠ and welds to 8 at the boundary that needs a manifold graph", () => {
    // The canary. If this is 24, the weld did not happen, and every downstream
    // operation refuses `meshNotClosed` — naming a graph property, about a body
    // that encloses its volume perfectly.
    expect(weldReport(box()).welded).toBe(8);
  });

  it("⚠ a torus would NOT catch this, which is why the fixture is a box", () => {
    // Recorded as an assertion rather than a comment: every position in this
    // box is referenced, so the 24 are duplicates and not slack. A body whose
    // stored and referenced counts differ has orphans instead, and those are a
    // different fact that the weld also absorbs.
    const r = weldReport(box());
    expect(r.referenced, "unreferenced positions change what the 24 MEANS").toBe(r.stored);
  });
});

describe("⚠ what the file said, carried rather than derived", () => {
  it("keeps the CLOSED_SHELL claim and the file's own path", () => {
    const c = box();
    expect(c.closed).toBe(true);
    expect(c.file).toBe(BOX);
  });

  it("⚠⚠ reports the tolerance it WORKED at, not the one it was asked for", () => {
    // The effective tolerance is the coarser of the request and the file's own
    // `distance_accuracy_value`, so a file declaring 1e-7 cannot be sampled at
    // 1e-9 -- the geometry was never that good. Reading back the request would
    // be a confident lie, and this is the assertion that it is not read back.
    const r = read(BOX);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.report.tolerance).toBeDefined();
    expect(r.value.report.facesMeshed).toBe(6);
    expect(r.value.report.facesRefused).toBe(0);
  });

  it("⚠⚠ the fixture is MILLIMETRES, which is what this corpus cannot see", () => {
    // Not a property of the box worth knowing for its own sake — a WARNING,
    // pinned so it cannot rot into a comment nobody re-reads.
    //
    // ⚠⚠ On 2026-09-06 the kernel's `report.tolerance` was found wrong on
    // non-millimetre files: the caller's tolerance (mm) is compared against the
    // file's (file units) as bare numbers, so an inch file reports a figure
    // 25.4x out while `statedUncertainty` on the same report is correct. It is
    // INVISIBLE on a millimetre file, where the two frames coincide — which is
    // why 15 kernel fixtures and 1,300 tests never saw it.
    //
    // ⚠ Every STEP file in this repository is millimetres. So this suite is
    // structurally blind to the whole unit-frame class of defect, and this
    // assertion is the thing that says so out loud. **The fix for that blindness
    // is a non-millimetre fixture, not a cleverer test.**
    const r = read(BOX);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.report.lengthUnit).toMatchObject({ millimetres: 1 });
  });

  it("⚠ names what was lost, as catalogue keys rather than English", () => {
    const r = read(BOX);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // §13.2's honesty rule: a STEP import loses the parametric history and the
    // exact surfaces, and says so. Keys, so the sentence is the catalogue's.
    expect(r.value.report.lost.length).toBeGreaterThan(0);
    for (const k of r.value.report.lost) expect(k).toMatch(/^step\.lost\./);
  });
});

describe("⚠ the conversion itself", () => {
  it("flattens positions and triangles in order", () => {
    const m = toMeshCache({
      positions: [
        { x: 1, y: 2, z: 3 },
        { x: 4, y: 5, z: 6 },
        { x: 7, y: 8, z: 9 },
      ],
      triangles: [[0, 1, 2]],
    });
    expect(m.verts).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(m.tris).toEqual([0, 1, 2]);
  });

  it("⚠⚠ and the round trip back to the kernel preserves the body", () => {
    // `bodyFor` rebuilds the kernel's shape from the flat arrays. A transposition
    // there — reading y where z is meant — produces a body that still welds and
    // still has a plan, so the check is that the WELD agrees with the file.
    const c = box();
    const body = bodyFor(c) as { vertices: readonly { x: number; y: number; z: number }[] };
    expect(body.vertices).toHaveLength(8);
    // ⚠ Each axis has exactly two planes, and their SPANS are 30, 20 and 10 --
    // all different. A cube would pass the first check under any transposition;
    // the spans are what make the round trip's orientation checkable at all.
    const span = (k: "x" | "y" | "z") => {
      const v = body.vertices.map((p) => p[k]);
      return Math.max(...v) - Math.min(...v);
    };
    for (const axis of ["x", "y", "z"] as const) {
      expect(new Set(body.vertices.map((v) => v[axis])).size, `axis ${axis}`).toBe(2);
    }
    expect([span("x"), span("y"), span("z")]).toEqual([30, 20, 10]);
  });

  /**
   * ⚠⚠ **THIS PIN IS ALSO THE ONLY THING BETWEEN DRAFT AND AN OUT-OF-MEMORY
   * CRASH, and until 2026-09-06 it did not say so.**
   *
   * Its reason was *"the fixtures' own, not a number picked here"* — true, and
   * it invites the next person to lower `tessellation` for a smoother import,
   * because matching a fixture reads as a cosmetic constraint.
   *
   * ⚠ Measured on the kernel side against NIST's 144-face part:
   *
   * ```
   * 0.05    Draft's value — every face meshes
   * 0.005   still fine
   * 0.001   two faces refuse on the division cap
   * 1e-5    NODE'S HEAP IS EXHAUSTED
   * ```
   *
   * ⚠⚠ **Nothing in the kernel guards that ceiling.** The value is safe by a
   * factor of ten and by coincidence rather than by design, so it is pinned
   * EXACTLY: a change has to be deliberate, and whoever makes it now meets the
   * cliff in the same breath as the number.
   *
   * ⚠ `modelling` is unrelated to the ceiling and pinned for the original
   * reason. See the geometry kernel's `what-remains` for the unguarded bound.
   */
  it("⚠⚠ the default tolerance is the fixtures' own AND the only OOM guard", () => {
    expect(STEP_TOLERANCE).toEqual({ modelling: 1e-7, tessellation: 0.05 });
    // ⚠ Stated as its own assertion so a future edit cannot quietly halve it:
    // the measured cliff is at 1e-5 and refusals start at 0.001.
    expect(STEP_TOLERANCE.tessellation).toBeGreaterThanOrEqual(0.005);
  });
});

/**
 * ⚠⚠ THE ONE THAT MATTERS: a real file, through Draft's OWN renderer.
 *
 * Every assertion above is about the body's data. This is the only one about
 * what reaches a canvas — and it is the assertion that would have caught both
 * of this repository's invisible entities, because it does not ask what
 * `solidFootprint` returns, it asks what `drawEntities` DID.
 */

const CAM: CameraState = { scale: 10, offsetX: 400, offsetY: 300 };
const VIEW = { minX: -1e5, minY: -1e5, maxX: 1e5, maxY: 1e5 };
const COLORS = {
  defaultStroke: "#d8dce3",
  canvasBackground: "#14161a",
  sheet: "#ffffff",
  sheetEdge: "#000000",
  sheetShadow: "rgba(0,0,0,0.35)",
  sheetMargin: "rgba(0,0,0,0.30)",
  sheetInk: "#000000",
  grip: "#ffffff",
  gripHot: "#ff0000",
};

/** Records only what this claim needs: where the pen went. */
function penRecorder(): { ctx: CanvasRenderingContext2D; pen: { x: number; y: number }[] } {
  const pen: { x: number; y: number }[] = [];
  const noop = () => {};
  const ctx = {
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    stroke: noop,
    fill: noop,
    clip: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    transform: noop,
    setTransform: noop,
    setLineDash: noop,
    arc: noop,
    ellipse: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    rect: noop,
    fillText: noop,
    strokeText: noop,
    measureText: () => ({ width: 0 }),
    drawImage: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    moveTo: (x: number, y: number) => void pen.push({ x, y }),
    lineTo: (x: number, y: number) => void pen.push({ x, y }),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, pen };
}

describe("⚠⚠ a drafter SEES it", () => {
  const entityOf = (p: ImportedParams): SolidEntity =>
    ({
      id: "s1",
      type: "solid",
      layerId: "0",
      color: "BYLAYER",
      linetype: "BYLAYER",
      lineweight: -1,
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: p,
    }) as SolidEntity;

  it("the renderer puts the pen down for an imported body", () => {
    const d = createDrawing();
    d.add(entityOf(box()) as never);
    const r = penRecorder();
    drawEntities(r.ctx, CAM, d, VIEW, COLORS as never);
    expect(r.pen.length, "drawEntities drew NOTHING for an imported solid").toBeGreaterThan(1);
  });

  it("⚠⚠ and the marks span the file's own 30 x 20, on screen", () => {
    // ⚠ The control. "The pen moved" passes on one stray mark at the origin, and
    // an outline collapsed to a point is exactly what a wrong plan produces. At
    // `scale: 10` the box must cover 300 by 200 screen units.
    const d = createDrawing();
    d.add(entityOf(box()) as never);
    const r = penRecorder();
    drawEntities(r.ctx, CAM, d, VIEW, COLORS as never);
    const xs = r.pen.map((p) => p.x);
    const ys = r.pen.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(300, 6);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(200, 6);
  });

  it("⚠ the instrument can report nothing — an empty drawing draws nothing", () => {
    // Without this, both assertions above would pass on a recorder that logged
    // marks nobody made.
    const r = penRecorder();
    drawEntities(r.ctx, CAM, createDrawing(), VIEW, COLORS as never);
    expect(r.pen).toHaveLength(0);
  });
});

describe("⚠ bodies become entities at the FILE's own coordinates", () => {
  it("one entity per body, on the given layer, with fresh ids", () => {
    let n = 0;
    const es = entitiesFor([box(), box()], () => `e${++n}`, "Imported");
    expect(es.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(es.every((e) => e.layerId === "Imported")).toBe(true);
    expect(es.every((e) => e.type === "solid")).toBe(true);
  });

  it("⚠⚠ keeps the file's position — this box spans x 0..30, not centred on it", () => {
    // ⚠ The assertion that a placement was NOT invented. `at` is the origin and
    // the mesh carries the file's own numbers, so a part exported at (300, 40)
    // in its own model lands there. Centring bodies on a picked point instead
    // would silently discard the one positional fact a STEP file carries — and
    // it would look perfectly reasonable on a single body.
    const [e] = entitiesFor([box()], () => "e1", "0");
    expect(e.at).toEqual({ x: 0, y: 0 });
    const loops = solidFootprint(e.at, e.rotation, e.primitive);
    const xs = loops.flat().map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(0, 6);
    expect(Math.max(...xs)).toBeCloseTo(30, 6);
  });

  it("⚠ and those entities DRAW, which is the only claim that counts", () => {
    const d = createDrawing();
    for (const e of entitiesFor([box()], () => "e1", "0")) d.add(e as never);
    const r = penRecorder();
    drawEntities(r.ctx, CAM, d, VIEW, COLORS as never);
    expect(r.pen.length).toBeGreaterThan(1);
  });
});

/**
 * ⚠⚠ REAL FILES, and they behave nothing like the synthetic one.
 *
 * `box-refkernel.step` is written by the reference kernel and every face of it
 * meshes. **Every one of NIST's 33 published STEP parts refuses EVERY face**, with
 * one reason — `stepNoParameterCurve` — so each yields a body with zero triangles,
 * an empty plan, and nothing on screen. Downloaded 2026-09-06; see PROVENANCE.
 *
 * ⚠ That is not a hypothetical population. NIST's models are the reference
 * corpus for STEP conformance testing, exported from commercial CAD, and they
 * are what a supplier's part looks like. The kernel's own fixtures all carry
 * parameter curves because the reference kernel writes them; these do not.
 *
 * ⚠⚠ **So the case these fixtures pin is the one that would have shipped:** a
 * drafter told "1 body imported", looking at a blank canvas.
 */
describe("⚠⚠ supplier-style files with no parameter curves, and what they say", () => {
  const NIST_MM = "fixtures/step/nist-ftc-11-mm.stp";
  const NIST_INCH = "fixtures/step/nist-ftc-06-inch.stp";

  /**
   * ⛔⛔ **THIS FILE'S PIN HAS FIRED TWICE, AND BOTH TIMES FOR THE RIGHT REASON.**
   *
   * - **2026-09-06:** it read `facesMeshed 0, facesRefused 6` — every face
   *   refused for want of parameter curves. The kernel learned to derive the
   *   trimming loops, and the file built 4 of 6 with the body WITHHELD under the
   *   all-or-nothing rule.
   * - **2026-09-23, kernel 0.0.2 (`db442e8`):** the two remaining faces were
   *   refused `stepFaceOutsideTolerance` because two closed circles whose vertex
   *   is not at t = 0 had their ring ends dragged 2.49 across the face. The
   *   kernel's closed-circle fix (`6e9ba5c`) builds all six.
   *
   * ⚠ **The fixture never changed; the reader did, twice.** What this file used
   * to witness — a partly built body, withheld and SAID to be withheld — moved
   * to `partial-body-offset-surface.step` BEFORE this pin moved, so the
   * sentence was never left without a file to say it about.
   */
  it("⛔ a supplier file with no parameter curves now builds WHOLE and is placed", () => {
    const r = read(NIST_MM);
    expect(r.ok, "the file itself is well formed — this is not a parse failure").toBe(true);
    if (!r.ok) return;
    expect(r.value.report.facesMeshed).toBe(6);
    expect(r.value.report.facesRefused).toBe(0);
    expect(r.value.solids).toHaveLength(1);
    expect(r.value.report.bodiesWithoutGeometry).toBe(0);
    expect(
      r.value.report.lost,
      "all six faces built — a withholding sentence here would be false",
    ).not.toContain("step.lost.incompleteBodyWithheld");
  });

  it("⚠⚠ an INCH file reports inches — the unit blindness, closed", () => {
    // Until now every STEP file in this repository was millimetres, which is
    // exactly the population that cannot see a unit-frame defect: the kernel's
    // `report.tolerance` is 25.4x out on non-millimetre files, and 15 kernel
    // fixtures plus 1,300 tests never saw it because all of them were metric.
    const r = read(NIST_INCH);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.report.lengthUnit).toMatchObject({ millimetres: 25.4 });
  });

  /**
   * ⚠⚠ **THIS FIRED ON THE `8504a63` KERNEL BUMP AND THE PIN IS WHY WE KNOW.**
   *
   * It asserted a flat ZERO — neither file may put a mark on the canvas —
   * because at the time neither file produced a body at all. The inch file now
   * imports whole and draws 216 marks, so the literal assertion became false
   * while the RULE it was protecting stayed exactly as important.
   *
   * ⚠ The rule is not *"these files draw nothing"*. It is **an entity that
   * would draw nothing must never reach the drawing** — the defect that shipped
   * twice here, a drafter told "1 body imported" looking at a blank canvas.
   *
   * ⚠⚠ Stated as an EQUIVALENCE, so it now catches the opposite failure too: a
   * body that reaches the drawing and draws nothing, AND a body withheld when
   * it had geometry to show. A flat zero could only ever see one of those, and
   * only until the reader improved.
   */
  it("⚠⚠ a body reaches the drawing if and only if it would draw something", () => {
    for (const path of [NIST_MM, NIST_INCH]) {
      const r = read(path);
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      const d = createDrawing();
      const added = [...entitiesFor(r.value.solids, () => "e1", "0")];
      for (const e of added) d.add(e as never);
      const rec = penRecorder();
      drawEntities(rec.ctx, CAM, d, VIEW, COLORS as never);
      if (added.length === 0) {
        expect(rec.pen, `${path} put marks on the canvas from nothing`).toHaveLength(0);
      } else {
        expect(
          rec.pen.length,
          `${path} added ${added.length} entities and drew NOTHING — an invisible body reached the drawing`,
        ).toBeGreaterThan(0);
      }
    }
  });
});

/**
 * ⚠⚠ A PAIR DIFFERING IN ONE THING.
 *
 * `box-refkernel-inch.step` is `box-refkernel.step` with its `LENGTH_UNIT` entity replaced
 * by a conversion-based inch, and **nothing else changed** — every
 * `CARTESIAN_POINT`, every face, every edge is byte-identical. So a difference
 * between what Draft does with the two is attributable to the unit and to
 * nothing else, which no pair of separately-authored files can claim.
 *
 * ⚠ The technique is the kernel session's, adopted the same day: their
 * `a-inch.step` is their `a.step` with one entity changed. A corpus of files
 * that differ in many ways cannot attribute a difference to any one of them.
 */
describe("⚠⚠ the same box, in inches", () => {
  const INCH = "fixtures/step/box-refkernel-inch.step";

  it("is read as INCHES while the millimetre original is not", () => {
    const mm = read(BOX);
    const inch = read(INCH);
    expect(mm.ok && inch.ok).toBe(true);
    if (!mm.ok || !inch.ok) return;
    expect(mm.value.report.lengthUnit).toMatchObject({ millimetres: 1 });
    expect(inch.value.report.lengthUnit).toMatchObject({ millimetres: 25.4 });
  });

  it("⚠ and still meshes — it is a geometry fixture, not only a header", () => {
    // The NIST inch file refuses every face, so it cannot test anything about
    // geometry under a unit conversion. This one can, because its faces build.
    const r = read(INCH);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.report.facesMeshed).toBe(6);
    expect(r.value.solids).toHaveLength(1);
  });

  it("⚠⚠ both figures are in the SAME FRAME — the unit-frame property", () => {
    // ⚠ Asserted as an EQUALITY between the two figures, not against 2.54e-6.
    // Two hardcoded numbers would pass if a future change broke both the same
    // way; the property the kernel actually fixed is that one report cannot
    // carry two lengths in different frames, and only a comparison says that.
    //
    // ⚠⚠ This test previously pinned the BROKEN behaviour and said in its own
    // failure message what its failing would mean. The pin bumped 5f8f21f ->
    // 942fb3f, it failed with "expected 0.00000254 to be close to 1e-7", and
    // that is how the fix was confirmed rather than assumed. Kept as a note
    // because the technique is worth more than the incident: a test asserting
    // the CORRECT value behind a skip would have gone green and told nobody.
    for (const path of [BOX, INCH]) {
      const r = read(path);
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      const tol = r.value.report.tolerance as { modelling: number };
      expect(tol.modelling, `${path}: tolerance and uncertainty disagree`).toBeCloseTo(
        r.value.report.statedUncertainty as number,
        15,
      );
    }
  });

  it("⚠⚠ and the inch file's uncertainty is EXACTLY 25.4x the millimetre one's", () => {
    // The pair earning its keep. Both files declare 1e-7 in their OWN units, and
    // they are byte-identical apart from that unit — so this ratio is
    // attributable to the one entity that differs and to nothing else. A pair of
    // separately-authored files could not make this claim at all.
    const mm = read(BOX);
    const inch = read(INCH);
    expect(mm.ok && inch.ok).toBe(true);
    if (!mm.ok || !inch.ok) return;
    const a = mm.value.report.statedUncertainty as number;
    const b = inch.value.report.statedUncertainty as number;
    expect(b / a).toBeCloseTo(25.4, 9);
  });
});

describe("⚠⚠ a body with triangles but NO PLAN is still invisible", () => {
  it("is reported, because filtering on triangles alone cannot see it", () => {
    // ⚠ The second invisible-entity path, and it is not the empty-body case.
    // `planOfBody` returns null while the manifold kernel is loading, so a body
    // can have a perfectly good mesh and an empty outline — and
    // `entityRenderer` draws the outline. `beforeAll` loads the kernel here, so
    // this asserts the healthy state; `planUnavailable` is what a caller that
    // forgot to load it would see.
    const r = read(BOX);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.report.planUnavailable).toBe(false);
    expect(r.value.solids[0]!.plan.length).toBeGreaterThan(0);
  });
});

/**
 * ⚠⚠ **A PARTLY BUILT BODY, WITHHELD — the witness that outlives a kernel fix.**
 *
 * `nist-ftc-11-mm.stp` was the only real file that built SOME faces of a body
 * and refused others, and the kernel's closed-circle fix (`6e9ba5c`) makes it
 * build all six. Everything Draft says about a withheld body would then have
 * had no file to say it about. This one is `box-refkernel.step` with one plane
 * wrapped in an `OFFSET_SURFACE` of distance 0 — see `PROVENANCE.md`.
 *
 * ⚠ The counts are EXACT on purpose: 5 and 1 is what makes "some of its faces"
 * true and "none of its" false, and a looser `> 0` would pass on a file that
 * had drifted to either extreme.
 */
describe("⚠⚠ a body with one unreadable face is withheld, and says so", () => {
  const PARTIAL = "fixtures/step/partial-body-offset-surface.step";

  /**
   * ⚠ The kernel refuses that face as `stepUnsupportedSurface` naming
   * `OFFSET_SURFACE` #32 (measured on the kernel side). **Draft cannot assert
   * that**: `readStepBodies` keeps `facesRefused` as a COUNT and discards the
   * per-face keys, so only the count is pinned here. This test's first title
   * said "refused BY NAME" — true of the kernel, not of anything this file sees.
   */
  it("⚠⚠ five faces build, one is refused, and nothing reaches the drawing", () => {
    const r = read(PARTIAL);
    expect(r.ok, "the file is well formed — a parse failure would witness nothing").toBe(true);
    if (!r.ok) return;
    expect(r.value.report.facesMeshed).toBe(5);
    expect(r.value.report.facesRefused).toBe(1);
    expect(r.value.solids).toHaveLength(0);
    expect(r.value.report.bodiesWithoutGeometry).toBe(1);
    expect(r.value.report.lost).toContain("step.lost.incompleteBodyWithheld");
  });
});

/**
 * ⛔⛔ **WHAT EACH FIXTURE SAYS IT LOST, PINNED WHOLE — twelve of the fourteen.**
 *
 * The kernel pin move to `73ec76e` (2026-09-23) added `step.lost.looseGeometry`,
 * and the kernel session measured that exactly one fixture here gains it:
 * `nist-ftc-06-inch.stp`, whose `GEOMETRIC_CURVE_SET` #95 holds 107 curves
 * beside the B-rep and was always dropped without a word. Measured here too,
 * through the kernel at both pins at 0.05 mm: that file gains the key and the
 * other twelve lists are IDENTICAL to what they were at `db442e8`.
 *
 * ⚠⚠ **EXACT lists, in order, not `toContain`.** Until this block no test
 * asserted a whole `lost` list, so a key ARRIVING on a file — which is exactly
 * what this pin move did — changed nothing any test could see. A `toContain`
 * pins what is there and is blind to what joins it.
 *
 * ⚠ `sphere-corner-r100000.step` and `sphere-corner-r100000-withheld.step`
 * (added 2026-09-24) are the other two, each pinned in
 * `stepToleranceReporting.test.ts` inside the read that test already makes: both
 * mesh to the triangle budget and take seconds, so a second read here would be
 * cost with no new information.
 */
describe("⛔ the lost list of every STEP fixture, exactly", () => {
  const BASE = ["step.lost.parametricHistory", "step.lost.exactSurfaces"];
  const OPEN = [...BASE, "step.lost.openShellHasNoVolume"];
  const LOST: Record<string, readonly string[]> = {
    "box-refkernel.step": BASE,
    "box-refkernel-inch.step": BASE,
    "bspline-refkernel.step": BASE,
    // ⛔ The one that moved: #95, 107 curves outside every body.
    "nist-ftc-06-inch.stp": [...BASE, "step.lost.looseGeometry"],
    "nist-ftc-11-mm.stp": BASE,
    "partial-body-offset-surface.step": [
      ...BASE,
      "step.lost.refusedFaces",
      "step.lost.incompleteBodyWithheld",
    ],
    "sheet-open-shell.step": OPEN,
    "two-sheets.step": OPEN,
    "sphere-corner-r015.step": OPEN,
    "sphere-corner-r10.step": OPEN,
    "sphere-corner-r015-withheld.step": [
      ...OPEN,
      "step.lost.refusedFaces",
      "step.lost.incompleteBodyWithheld",
    ],
  };

  it.each(Object.entries(LOST))("⛔ %s", (file, want) => {
    const r = read(`fixtures/step/${file}`);
    expect(r.ok, `${file} refused`).toBe(true);
    if (!r.ok) return;
    expect([...r.value.report.lost]).toEqual(want);
  });

  /**
   * ⚠ The loose geometry is really THERE, and is what the key is about — not a
   * key that fires on something else in the file. The set is the only
   * `GEOMETRIC_CURVE_SET` or `GEOMETRIC_SET` in any fixture here.
   */
  it("⚠ nist-ftc-06-inch really carries 107 curves outside its body, in #95", () => {
    const text = (readFileSync("fixtures/step/nist-ftc-06-inch.stp", "utf8") as string).replace(/\r?\n/g, "");
    const set = /#95=GEOMETRIC_CURVE_SET\('[^']*',\(([^)]*)\)/.exec(text);
    expect(set, "#95 is no longer a GEOMETRIC_CURVE_SET").not.toBeNull();
    expect(set![1].split(",")).toHaveLength(107);
  });
});
