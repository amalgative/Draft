import { describe, expect, it } from "vitest";
import { buildWireframe, worldPathsOf } from "./wireframe";
import { buildFaces } from "./faces";
import { pick3d } from "./pick3d";
import { Drawing } from "../scene/drawing";
import { makeLine, DEFAULT_APPEARANCE, type Entity, type EntityId } from "../scene/entity";
import { makeBlockRefFields, type BlockDefinitionId } from "../scene/block";

/**
 * ⚠⚠ **A BLOCK REFERENCE AND AN ARRAY DREW NOTHING IN THE 3D PANE.**
 *
 * Reproduced through the pane's own expression (`View3D.tsx:681`) rather than
 * described: **a drawing of one line and one block reference produced ONE
 * segment.** The reference contributed nothing at all.
 *
 * ⚠ The cause is one missing step, and both halves of it already shipped. The
 * 2D renderer expands composites before it strokes them —
 * `flattenBlockRef(e, …)` at `entityRenderer.ts:630` and `drawing.arrayItems(e)`
 * six lines later — and the 3D pane passed **raw model-space entities** into
 * `buildWireframe`. `worldPathsOf` sends everything but a solid through
 * `flatten`, and `flatten` answers `[]` for every composite.
 *
 * ⚠⚠ **`flatten` is not the bug and was not changed.** Its `[]` is a deliberate
 * answer: it means PRIMITIVE GEOMETRY, and half this codebase depends on that.
 * The expansion belongs above it.
 *
 * ## ⚠ Why the fix is in `worldPathsOf` and not in the pane
 *
 * `worldPathsOf`'s own comment is the argument: *"what is DRAWN and what is
 * PICKED cannot disagree about where an entity is."* `pick3d` imports it for
 * exactly that reason, so an array was unpickable **because** it was undrawn —
 * one fault with two symptoms. Fixing `View3D.tsx` alone would have left
 * `subobjectEdit.ts` and `pick3d` on raw entities and split the two apart.
 */

let counter = 0;
const nextId = () => `w${++counter}` as EntityId;

/** A drawing holding one definition, one reference to it, and a loose line. */
function harness() {
  const drawing = new Drawing("w", "W");
  drawing.setBlock({
    id: "B" as BlockDefinitionId,
    name: "B",
    basePoint: { x: 0, y: 0 },
    entities: [makeLine(nextId(), { x: 0, y: 0 }, { x: 5, y: 0 }, "0")],
  } as never);
  const ref = {
    id: nextId(),
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("B" as BlockDefinitionId, { x: 0, y: 20 }, {}),
  } as unknown as Entity;
  const loose = makeLine(nextId(), { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
  drawing.addMany([loose, ref]);
  return { drawing, ref, loose };
}

/** What the pane itself passes — the line this bug lived on. */
const shownOf = (d: Drawing) => [...d.modelSpace().all()].filter((e) => d.visible(e));

describe("⚠⚠ composites reach the 3D pane", () => {
  it("⚠⚠ THE REGRESSION CASE — a line and a block reference are TWO segments", () => {
    /**
     * ⚠ The exact reproduction, kept as written: before the fix this returned
     * **1**, and one is what a drafter saw — a block placed in the model and
     * absent from the 3D view.
     */
    const { drawing } = harness();
    const wire = buildWireframe(shownOf(drawing), {
      tolerance: 0.01,
      colorOf: () => "#fff",
      parts: (e) => drawing.parts3d(e),
    });
    expect(wire.segmentCount).toBe(2);
  });

  it("⚠ a block reference contributes its DEFINITION'S geometry, where it is placed", () => {
    // ⚠ Not merely "some segments": the definition's line is at y=0 and the
    // reference is at y=20, so a reader that expanded but forgot the transform
    // would produce the right COUNT in the wrong place.
    const { drawing, ref } = harness();
    const paths = worldPathsOf(ref, 0.01, (e) => drawing.parts3d(e));
    expect(paths).toHaveLength(1);
    expect(paths[0]!.map((p) => [p.x, p.y])).toEqual([
      [0, 20],
      [5, 20],
    ]);
  });

  it("⚠⚠ an ARRAY contributes EVERY item, not just its source", () => {
    /**
     * ⚠ The count is the assertion that separates "expanded" from "drew the
     * source once". A 3-item array of one line is three paths, at three places.
     */
    const { drawing } = harness();
    const src = makeLine(nextId(), { x: 0, y: 0 }, { x: 1, y: 0 }, "0");
    drawing.add(src);
    const arr = {
      id: nextId(),
      type: "array" as const,
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: { x: 0, y: 0 },
      sourceIds: [src.id],
      params: { kind: "rectangular" as const, rows: 1, columns: 3, rowSpacing: 0, columnSpacing: 10 },
      placements: [
        { offset: { x: 0, y: 0 }, turn: 0 },
        { offset: { x: 10, y: 0 }, turn: 0 },
        { offset: { x: 20, y: 0 }, turn: 0 },
      ],
    } as unknown as Entity;
    const paths = worldPathsOf(arr, 0.01, (e) => drawing.parts3d(e));
    expect(paths).toHaveLength(3);
    expect(paths.map((p) => p[0]!.x).sort((a, b) => a - b)).toEqual([0, 10, 20]);
  });

  it("⚠⚠ and PICKING agrees with drawing — asserted through pick3d, not by eye", () => {
    /**
     * ⚠ One fault, two symptoms: the array was unpickable **because** it was
     * undrawn. This is the assertion that keeps them one fault — a fix applied
     * to the pane alone would draw the reference and still fail to pick it.
     */
    const { drawing, ref } = harness();
    const project = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y, depth: 0 });
    const hits = pick3d(
      shownOf(drawing),
      project,
      { x: 2.5, y: 20 },
      2,
      0.01,
      (e) => drawing.parts3d(e),
    );
    expect(hits.map((h) => h.entity.id)).toContain(ref.id);
  });

  it("⚠ WITHOUT a lookup a composite is still empty, and that is not a regression", () => {
    /**
     * ⚠⚠ **The parameter is optional and every existing caller omits it** —
     * `viewportProjection.ts` and a dozen tests. Omitting it must mean exactly
     * what it meant before, or this change reaches further than the 3D pane.
     */
    const { ref } = harness();
    expect(worldPathsOf(ref, 0.01)).toEqual([]);
  });
});

describe("⚠⚠ and composites SHADE — the half-state this fix made and then closed", () => {
  /**
   * ⚠⚠ **Expanding `worldPathsOf` alone produced a state that did not exist
   * before it: a block of solids drawing its EDGES and no FACES.** `buildFaces`
   * iterates raw entities exactly as `buildWireframe` did, so it had the same
   * gap on a different axis.
   *
   * ⚠ **"It was wholly absent before, so edges-only is more than nothing" is
   * true and is not the test.** The test is whether a drafter can tell something
   * is wrong — and a block drawing outlines with no surfaces looks BROKEN in a
   * way that a block drawing nothing does not.
   *
   * ⚠ The regression case, measured before the fix:
   *
   * ```
   * a thickened line, alone           2 surface triangles
   * the same line inside a blockref   0
   * ```
   */
  const faceCount = (m: { positions: Float32Array }) => m.positions.length / 9;

  /** ⚠ A thickened line is the cheapest face-bearing entity — §16.8's surface. */
  function thickHarness() {
    const drawing = new Drawing("f", "F");
    const thick = {
      ...makeLine(nextId(), { x: 0, y: 0 }, { x: 5, y: 0 }, "0"),
      thickness: 3,
    } as Entity;
    drawing.setBlock({
      id: "T" as BlockDefinitionId,
      name: "T",
      basePoint: { x: 0, y: 0 },
      entities: [thick],
    } as never);
    const ref = {
      id: nextId(),
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("T" as BlockDefinitionId, { x: 0, y: 0 }, {}),
    } as unknown as Entity;
    return { drawing, thick, ref };
  }

  const opts = (d: Drawing) => ({
    tolerance: 0.01,
    colorOf: () => "#fff",
    parts: (e: Entity) => d.parts3d(e),
  });

  it("⚠⚠ THE REGRESSION CASE — a blockref shades exactly as its contents do", () => {
    const { drawing, thick, ref } = thickHarness();
    const bare = faceCount(buildFaces([thick], opts(drawing)).surfaces);
    const inside = faceCount(buildFaces([ref], opts(drawing)).surfaces);
    // ⚠ Measured before the fix: bare 2, inside 0.
    expect(bare).toBe(2);
    expect(inside).toBe(bare);
  });

  it("⚠ an ARRAY shades every item, not just its source", () => {
    const { drawing } = thickHarness();
    const src = { ...makeLine(nextId(), { x: 0, y: 0 }, { x: 1, y: 0 }, "0"), thickness: 2 } as Entity;
    drawing.add(src);
    const arr = {
      id: nextId(),
      type: "array" as const,
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: { x: 0, y: 0 },
      sourceIds: [src.id],
      params: { kind: "rectangular" as const, rows: 1, columns: 3, rowSpacing: 0, columnSpacing: 10 },
      placements: [
        { offset: { x: 0, y: 0 }, turn: 0 },
        { offset: { x: 10, y: 0 }, turn: 0 },
        { offset: { x: 20, y: 0 }, turn: 0 },
      ],
    } as unknown as Entity;
    const one = faceCount(buildFaces([src], opts(drawing)).surfaces);
    const all = faceCount(buildFaces([arr], opts(drawing)).surfaces);
    expect(all).toBe(one * 3);
  });

  it("⚠ edges and faces now agree about the same block, which is the whole point", () => {
    /**
     * ⚠⚠ The state this closes: **wireframe non-zero and faces zero.** A drafter
     * seeing outlines with no surfaces reports a bug; a drafter seeing nothing
     * reports a different one. Asserting both together is what stops the halves
     * drifting apart again.
     */
    const { drawing, ref } = thickHarness();
    expect(buildWireframe([ref], opts(drawing)).segmentCount).toBeGreaterThan(0);
    expect(faceCount(buildFaces([ref], opts(drawing)).surfaces)).toBeGreaterThan(0);
  });

  it("⚠ WITHOUT the lookup a composite still shades nothing, as before", () => {
    // The same control the wireframe half carries: omitting the argument must
    // mean what it meant before, or this reaches past the 3D pane.
    const { drawing, ref } = thickHarness();
    void drawing;
    expect(faceCount(buildFaces([ref], { tolerance: 0.01, colorOf: () => "#fff" }).surfaces)).toBe(0);
  });

  it("suppresses shaded solid facet cages inside BlockRefEntity when opts.include excludes solids", () => {
    const drawing = new Drawing("blk-solid", "Block Solid");
    const solid = {
      id: nextId(),
      type: "solid" as const,
      layerId: "ENTOURAGE_3D",
      ...DEFAULT_APPEARANCE,
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: { kind: "box" as const, length: 1000, width: 1000, height: 2000 },
    } as Entity;
    drawing.setBlock({
      id: "TREE" as BlockDefinitionId,
      name: "TREE",
      basePoint: { x: 0, y: 0 },
      entities: [solid],
    } as never);
    const ref = {
      id: nextId(),
      layerId: "ENTOURAGE_3D",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("TREE" as BlockDefinitionId, { x: 5000, y: 5000 }, {}),
    } as unknown as Entity;
    drawing.add(ref);

    // Full wireframe includes the solid's edges
    const full = buildWireframe([ref], {
      tolerance: 0.01,
      colorOf: () => "#0f0",
      parts: (e) => drawing.parts3d(e),
    });
    expect(full.segmentCount).toBeGreaterThan(0);

    // Shaded mode excludes solid sub-parts via opts.include -> 0 wireframe cage segments
    const shaded = buildWireframe([ref], {
      tolerance: 0.01,
      colorOf: () => "#0f0",
      parts: (e) => drawing.parts3d(e),
      include: (e) => e.type !== "solid",
    });
    expect(shaded.segmentCount).toBe(0);
  });
});
