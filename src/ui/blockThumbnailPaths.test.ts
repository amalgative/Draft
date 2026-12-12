import { describe, expect, it } from "vitest";
import { thumbnailPaths } from "./blockThumbnailPaths";
import type { BlockDefinition } from "../engine/scene/block";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  makePoint,
  type Entity,
  type XLineEntity,
} from "../engine/scene/entity";
import { makeBlockRefFields } from "../engine/scene/block";
import { makeTable } from "../commands/draw/tableCommands";
import { pt } from "../engine/geometry/vec";

/**
 * The projection behind the Blocks and Xrefs panels' thumbnails.
 *
 * ⚠⚠ **The whole reason this is a separate module is the Y FLIP.** Drawing Y
 * runs up and SVG's runs down, so a missing negation draws every symbol as its
 * own mirror image — and a mirrored drawing still looks like a drawing. Nothing
 * in a screenshot review reliably catches that; a coordinate does.
 */
const SIZE = 34;

const def = (entities: Entity[], id = "B1"): BlockDefinition => ({
  id,
  name: id,
  basePoint: pt(0, 0),
  entities,
});

/** A construction line, whose bounds are infinite on purpose (§5.9). */
const xline: XLineEntity = {
  id: "X",
  type: "xline",
  at: pt(0, 0),
  dir: pt(1, 1),
  layerId: "0",
  ...DEFAULT_APPEARANCE,
};

/** Every "x,y" pair in a result, as numbers. */
const points = (paths: string[]): { x: number; y: number }[] =>
  paths
    .flatMap((p) => p.split(" "))
    .map((pair) => {
      const [x, y] = pair.split(",").map(Number);
      return { x, y };
    });

describe("the block thumbnail's projection", () => {
  it("⚠⚠ FLIPS Y — a line running UP the drawing runs UP the picture", () => {
    // The one assertion that separates the right answer from its mirror. In the
    // drawing, b is ABOVE a. In SVG, "above" is a SMALLER y.
    const paths = thumbnailPaths(def([makeLine("L", pt(0, 0), pt(0, 10), "0")]), () => undefined, SIZE);
    expect(paths).not.toBeNull();
    const [a, b] = points(paths!);
    expect(b.y, "the picture is upside down — the Y flip is missing or doubled").toBeLessThan(a.y);
  });

  it("⚠ does NOT flip X — a line running right runs right", () => {
    // The control for the test above: if someone 'fixes' a mirror by negating
    // both axes, the drawing comes out rotated 180° and the Y test still passes.
    const paths = thumbnailPaths(def([makeLine("L", pt(0, 0), pt(10, 0), "0")]), () => undefined, SIZE);
    const [a, b] = points(paths!);
    expect(b.x, "X was negated too — that is a 180° rotation, not a flip").toBeGreaterThan(a.x);
  });

  it("centres the geometry, wherever in the world it is", () => {
    // ⚠ A definition drawn far from the origin must frame identically to one at
    // it: the thumbnail shows a SHAPE, not a position. A projection that scaled
    // about the world origin instead of the box centre passes every test whose
    // fixture sits at the origin — the same fixture fault that let three mutants
    // through in `crossPlaneMove` today.
    const near = thumbnailPaths(def([makeLine("L", pt(0, 0), pt(10, 4), "0")]), () => undefined, SIZE);
    const far = thumbnailPaths(
      def([makeLine("L", pt(9000, -4000), pt(9010, -3996), "0")]),
      () => undefined,
      SIZE,
    );
    expect(far).toEqual(near);
  });

  it("fits inside the box, with the padding respected", () => {
    const paths = thumbnailPaths(def([makeCircle("C", pt(0, 0), 50, "0")]), () => undefined, SIZE);
    for (const p of points(paths!)) {
      expect(p.x).toBeGreaterThanOrEqual(2.9);
      expect(p.x).toBeLessThanOrEqual(SIZE - 2.9);
      expect(p.y).toBeGreaterThanOrEqual(2.9);
      expect(p.y).toBeLessThanOrEqual(SIZE - 2.9);
    }
  });

  it("⚠ scales the CHORD tolerance, so a huge circle is not a hexagon", () => {
    // `flatten`'s tolerance is in DRAWING units. A fixed one makes a 10 mm bolt
    // smooth and a 50 m arc a polygon; both must come out with the same curve
    // quality because both are drawn at 34 px.
    const small = thumbnailPaths(def([makeCircle("C", pt(0, 0), 0.01, "0")]), () => undefined, SIZE);
    const huge = thumbnailPaths(def([makeCircle("C", pt(0, 0), 100000, "0")]), () => undefined, SIZE);
    const n = (p: string[] | null) => points(p!).length;
    expect(Math.abs(n(small) - n(huge)), "the tolerance is not scale-free").toBeLessThanOrEqual(1);

    // ⚠⚠ **AND FINE ENOUGH, which scale-freeness does NOT imply.** The first
    // version of this test had only the line above, and it passed while every
    // circle in the panel drew as a visible hexagon: both fixtures fill the box,
    // so both were equally coarse and the comparison could not see it. Found by
    // rendering the panel and looking at it. A circle is 4 points at its worst,
    // so the floor is what separates round from polygonal.
    expect(n(huge), "a circle filling the thumbnail is drawn as a polygon").toBeGreaterThanOrEqual(16);
  });

  it("⚠⚠ expands a NESTED definition rather than drawing an empty box", () => {
    // `flatten` returns NOTHING for a blockref — it cannot see the definition
    // table — so a block built out of other blocks would draw as blank. §7.4's
    // nesting is ordinary, and this is the walk that has to happen.
    const inner = def([makeLine("L", pt(0, 0), pt(10, 0), "0")], "INNER");
    const outer = def(
      [{ id: "R", layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("INNER", pt(0, 0)) }],
      "OUTER",
    );
    const lookup = (id: string) => (id === "INNER" ? inner : undefined);
    const paths = thumbnailPaths(outer, lookup, SIZE);
    expect(paths, "a nested definition drew nothing").not.toBeNull();
    expect(paths!.length).toBeGreaterThan(0);
  });

  it("⚠⚠ an XLINE's infinite bounds do not collapse the picture", () => {
    // `entityBounds` answers a construction line with ±Infinity on purpose
    // (§5.9). Folding that into the box makes every span infinite, `k` zero and
    // every thumbnail in the panel a dot — so the real geometry beside it must
    // still frame exactly as though the xline were not there.
    const line = makeLine("L", pt(0, 0), pt(10, 4), "0");
    const alone = thumbnailPaths(def([line]), () => undefined, SIZE);
    const withXline = thumbnailPaths(def([line, xline]), () => undefined, SIZE);
    expect(withXline).toEqual(alone);
  });

  it("tells NO GEOMETRY apart from NO PATH", () => {
    // Two different facts, and the component renders them differently: null is
    // "there is nothing here", [] is "there is something with no path to draw".
    expect(thumbnailPaths(def([]), () => undefined, SIZE)).toBeNull();
    expect(thumbnailPaths(def([makePoint("P", pt(3, 3), "0")]), () => undefined, SIZE)).toEqual([]);
  });
});

/**
 * ⛔⛔ **A BLOCK OF ANNOTATION THUMBNAILED AS A FRAMED BLANK.** Measured before
 * the fix: a definition whose only content was a 3×3 table produced **0 paths**,
 * against **1** for the same definition holding a line.
 *
 * ⚠⚠ The failure was worse than "no thumbnail", and that is why it survived:
 * `boundsOf` uses `entityBounds`, which is total, so the box was found perfectly
 * and the component rendered its **third** state — a frame with nothing in it,
 * which is the state reserved for *"there is a box and no shape"*. A block full
 * of schedules and title-block text reported itself as empty.
 *
 * ⛔ The cause was `flatten`, which answers *what PATH does this draw* for TRIM,
 * FILLET and the hatch boundary walker, and therefore returns nothing for table,
 * dimension, text, hatch, blockref, array, image, underlay and viewport.
 *
 * ⚠ No signature change was needed and I had wrongly reported that one was.
 * `PlotContext` asks for nine required fields but only three are style tables,
 * and its own comment says it takes lookups rather than a drawing *"because
 * plotting is downstream of it"* — so the `lookup` this function already
 * receives is enough. The styles are DEFAULTS, which is invisible at 34 px and
 * would not be acceptable on a surface drawn to scale.
 */
describe("⛔⛔ a block of ANNOTATION is not a framed blank", () => {
  const table = (): Entity =>
    ({ ...makeTable("T", pt(0, 0), 3, 3, "0") }) as unknown as Entity;

  it("⛔ a table-only definition draws its grid", () => {
    const paths = thumbnailPaths(def([table()]), () => undefined, SIZE);
    expect(
      paths,
      "a table-only block has no BOX either, which is a different defect",
    ).not.toBeNull();
    expect(
      paths!.length,
      "a table-only block thumbnails as a framed BLANK — the component's " +
        "'box but no shape' state, about a block that is full of geometry",
    ).toBeGreaterThan(1);
  });

  /**
   * ⛔ The control. A line thumbnailed correctly all along, so an empty result
   * from both would mean the harness rather than the entity type.
   */
  it("⛔ control: a line-only definition still draws, so an empty result means the type", () => {
    const line = makeLine("L", pt(0, 0), pt(10, 0), "0");
    const paths = thumbnailPaths(def([line]), () => undefined, SIZE);
    expect(paths, "the harness produced no thumbnail at all").not.toBeNull();
    expect(paths!.length).toBe(1);
  });

  /**
   * ⚠ And the mixed case, which is what a real title block is: the annotation
   * must be ADDED to the geometry rather than replacing it.
   */
  it("⚠ a table beside a line draws both", () => {
    const line = makeLine("L", pt(0, 0), pt(10, 0), "0");
    const only = thumbnailPaths(def([line]), () => undefined, SIZE)!;
    const both = thumbnailPaths(def([table(), line]), () => undefined, SIZE)!;
    expect(both.length, "the table displaced the line instead of joining it").toBeGreaterThan(
      only.length,
    );
  });
});
