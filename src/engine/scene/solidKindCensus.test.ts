import { describe, expect, it } from "vitest";
import {
  solidEdges,
  solidFaces,
  solidFootprint,
  solidOutlineHit,
  solidPlanBounds,
  profilePoint,
  type MeshCache,
  type SolidPrimitive,
} from "./solid";
import type { Point } from "../geometry/vec";

/**
 * ⚠⚠ **EVERY SOLID KIND IS VISIBLE, IN BOTH PANES, AND CAN BE PICKED.**
 *
 * `entityRenderer`'s `case "solid"` draws by walking `flatten()`'s loops and
 * then **breaks**. So a kind whose `solidFootprint` returns `[]` draws
 * **nothing at all** in the plan — with bounds, snapping, transforms, the
 * Properties palette and the 3D pane all working perfectly, and `tsc` silent.
 *
 * ⚠⚠ **`tsc` forces the CASE to exist; it cannot force the case to RETURN
 * ANYTHING.** Adding a kind to `SolidPrimitive` raises exactly ten
 * "lacks ending return statement" errors, every one of which is discharged by
 * writing `return [];`. That is the whole distance between "it compiles" and
 * "a drafter can see it", and this project has crossed it the wrong way twice —
 * every SOLID was invisible in the plan from the BOX commit until 2026-07-25,
 * and §5.14's REGION shipped drawing nothing with 7,130 tests green.
 *
 * ⚠ **Derived from the TYPE, not from a list.** `CASES` is
 * `Record<SolidPrimitive["kind"], Case>` and NOT `Partial<`, so a fourteenth
 * kind fails to compile here until somebody says what it looks like. A census
 * over a hand-written set of kinds is blind to the next one in exactly the way
 * the renderer is — which is not hypothetical: `solid.test.ts` sweeps
 * `pressPullTop` over four kinds in an `as SolidPrimitive` array, and that array
 * has no way of noticing a fifth.
 *
 * ⚠⚠ **MEASURED, not argued.** `solidFootprint`'s `case "sphere"` was mutated to
 * `return []` — a sphere that draws nothing at all in the plan:
 *
 *     solidKindCensus.test.ts    1 failed  53 passed   <- names the sphere
 *     solid.test.ts             79 passed              <- entirely happy
 *
 * **The dedicated 79-test solid suite does not notice.** It checks that each
 * kind's footprint is the RIGHT shape when asked for, and every one of those
 * assertions is written inside a test that is already about that kind — so a
 * kind which stops answering at all is simply a test nobody wrote.
 *
 * ⚠ **What this file does NOT claim.** It does not check that a footprint is the
 * RIGHT shape — `solid.test.ts` does that per kind, in detail. It checks only
 * that each kind produces something rather than nothing, which is the failure
 * the per-kind tests cannot have because they are written by someone who is
 * thinking about that kind.
 */

const ORIGIN: Point = { x: 0, y: 0 };

/** A unit cube's mesh, for the kinds whose definition IS a mesh. */
const CUBE: MeshCache = {
  verts: [0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0, 0, 0, 2, 2, 0, 2, 2, 2, 2, 0, 2, 2],
  tris: [
    0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7,
    4, 3, 4, 0,
  ],
};

/** That cube's plan outline, closed the way every footprint is. */
const CUBE_PLAN: Point[][] = [
  [
    { x: -1, y: -1 },
    { x: 1, y: -1 },
    { x: 1, y: 1 },
    { x: -1, y: 1 },
    { x: -1, y: -1 },
  ],
];

interface Case {
  readonly primitive: SolidPrimitive;
  /**
   * A point the plan outline passes near, in world coordinates. Declared per
   * kind rather than derived, because deriving it from the footprint would make
   * the pick test agree with the footprint test by construction.
   */
  readonly onOutline: Point;
}

const CASES: Record<SolidPrimitive["kind"], Case> = {
  box: {
    primitive: { kind: "box", length: 10, width: 6, height: 4 },
    onOutline: { x: 5, y: 0 },
  },
  cylinder: {
    primitive: { kind: "cylinder", radius: 10, height: 25 },
    onOutline: { x: 10, y: 0 },
  },
  cone: {
    primitive: { kind: "cone", radius: 10, topRadius: 0, height: 30 },
    onOutline: { x: 10, y: 0 },
  },
  pyramid: {
    primitive: { kind: "pyramid", sides: 6, radius: 10, topRadius: 0, height: 20 },
    // ⚠ (0, 10), not (10, 0): `ringOf` starts a polygon at 90 degrees, so a
    // hexagon of radius 10 has a VERTEX on +Y and a flat facing +X.
    onOutline: { x: 0, y: 10 },
  },
  extrusion: {
    primitive: {
      kind: "extrusion",
      profileId: "P",
      loop: [
        { x: 0, y: 0 },
        { x: 8, y: 0 },
        { x: 8, y: 5 },
        { x: 0, y: 5 },
      ],
      height: 6,
    },
    onOutline: { x: 8, y: 2.5 },
  },
  wedge: {
    primitive: { kind: "wedge", length: 10, width: 6, height: 4 },
    onOutline: { x: 5, y: 0 },
  },
  sphere: {
    primitive: { kind: "sphere", radius: 10 },
    onOutline: { x: 10, y: 0 },
  },
  torus: {
    primitive: { kind: "torus", radius: 20, tubeRadius: 5 },
    onOutline: { x: 25, y: 0 },
  },
  revolution: {
    primitive: {
      kind: "revolution",
      profileId: "P",
      // ⚠ Built with `profilePoint`, not `{t, r}` literals. The fields are
      // BRANDED (`Axial`/`Radial`) and its argument names them `alongAxis` and
      // `outFromAxis`, so the swap that would silently make a different solid
      // does not compile. A literal pair typechecks nowhere and reads as either.
      section: [
        profilePoint({ alongAxis: 0, outFromAxis: 4 }),
        profilePoint({ alongAxis: 10, outFromAxis: 4 }),
      ],
    },
    // ⚠⚠ A revolution's plan is TWO OPEN LOOPS — (0,4)-(10,4) and (0,-4)-(10,-4)
    // for this profile — not a closed outline. The axis lies in the plan, so
    // what a drafter sees from above is the profile's two extreme lines with no
    // end caps. Measured, not assumed: (4, 0) is inside that pair and correctly
    // does NOT hit, which is what made this fixture wrong at first.
    onOutline: { x: 5, y: 4 },
  },
  sweep: {
    primitive: {
      kind: "sweep",
      profileId: "P",
      pathId: "Q",
      section: [
        { x: -1, y: -1 },
        { x: 1, y: -1 },
        { x: 1, y: 1 },
        { x: -1, y: 1 },
      ],
      path: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
      ],
      pathClosed: false,
      aligned: true,
    },
    onOutline: { x: 10, y: 1 },
  },
  loft: {
    primitive: {
      kind: "loft",
      sections: [
        {
          id: "a",
          loop: [
            { x: -4, y: -4 },
            { x: 4, y: -4 },
            { x: 4, y: 4 },
            { x: -4, y: 4 },
          ],
          z: 0,
        },
        {
          id: "b",
          loop: [
            { x: -2, y: -2 },
            { x: 2, y: -2 },
            { x: 2, y: 2 },
            { x: -2, y: 2 },
          ],
          z: 10,
        },
      ],
    },
    onOutline: { x: 4, y: 0 },
  },
  boolean: {
    primitive: {
      kind: "boolean",
      op: "union",
      operandIds: ["a", "b"],
      targets: 1,
      mesh: CUBE,
      plan: CUBE_PLAN,
    },
    onOutline: { x: 1, y: 0 },
  },
  fillet: {
    primitive: { kind: "fillet", sourceId: "a", radius: 0.5, mesh: CUBE, plan: CUBE_PLAN },
    onOutline: { x: 1, y: 0 },
  },
  chamfer: {
    primitive: {
      kind: "chamfer",
      sourceId: "a",
      base: "+z",
      edges: ["+x+z"],
      dBase: 0.5,
      dOther: 0.25,
      mesh: CUBE,
      plan: CUBE_PLAN,
    },
    onOutline: { x: 1, y: 0 },
  },
  imported: {
    // ⚠ The third mesh body. It answers every question below through the same
    // fall-through `boolean` and `fillet` use, which is the point of putting it
    // there — but this case is what says so, rather than an assumption that a
    // kind added to a fall-through inherits the fall-through's coverage.
    primitive: {
      kind: "imported",
      mesh: CUBE,
      plan: CUBE_PLAN,
      file: "/parts/bracket.step",
      name: "BRACKET",
      closed: true,
    },
    onOutline: { x: 1, y: 0 },
  },
};

const kinds = Object.keys(CASES) as SolidPrimitive["kind"][];

describe("⚠⚠ every solid kind draws something in the PLAN", () => {
  for (const kind of kinds) {
    it(`${kind} has a footprint with at least one usable loop`, () => {
      // ⚠ Two vertices minimum, because `entityRenderer` skips `loop.length < 2`
      // outright — a footprint of single points is drawn exactly as nothing is,
      // and would pass a bare "not empty" assertion.
      const loops = solidFootprint(ORIGIN, 0, CASES[kind].primitive);
      expect(loops.length, `${kind} has NO footprint loops — it draws nothing`).toBeGreaterThan(0);
      expect(
        loops.some((l) => l.length >= 2),
        `${kind}'s loops are all shorter than 2 points, which the renderer skips`,
      ).toBe(true);
    });
  }
});

describe("⚠⚠ and something in the 3D pane", () => {
  for (const kind of kinds) {
    it(`${kind} has faces and edges`, () => {
      const faces = solidFaces(ORIGIN, 0, 0, CASES[kind].primitive);
      const edges = solidEdges(ORIGIN, 0, 0, CASES[kind].primitive);
      expect(faces.length, `${kind} has no faces`).toBeGreaterThan(0);
      expect(
        faces.some((f) => f.length >= 3),
        `${kind} has no face with three corners`,
      ).toBe(true);
      expect(edges.length, `${kind} has no edges`).toBeGreaterThan(0);
    });
  }
});

describe("⚠ and can be found by the things that look for it", () => {
  for (const kind of kinds) {
    it(`${kind} has real plan bounds`, () => {
      // A kind whose bounds collapse cannot be zoomed to, box-selected, or
      // culled correctly — and an empty footprint tends to produce exactly that,
      // so this is a second reading of the same failure by a different route.
      const b = solidPlanBounds(ORIGIN, 0, CASES[kind].primitive);
      for (const [n, v] of Object.entries(b)) {
        expect(Number.isFinite(v), `${kind}'s ${n} is ${v}`).toBe(true);
      }
      expect(b.maxX - b.minX, `${kind} has zero width in plan`).toBeGreaterThan(0);
      expect(b.maxY - b.minY, `${kind} has zero depth in plan`).toBeGreaterThan(0);
    });

    it(`${kind} can be picked on its outline`, () => {
      expect(
        solidOutlineHit(ORIGIN, 0, CASES[kind].primitive, CASES[kind].onOutline, 0.5),
        `${kind} cannot be selected at ${JSON.stringify(CASES[kind].onOutline)}`,
      ).toBe(true);
    });
  }
});

describe("⚠⚠ the census itself", () => {
  it("covers every kind the type has, and knows how many that is", () => {
    // ⚠ The count is asserted so that a kind ADDED and given a case here still
    // shows up in a diff as a deliberate change. `Record` already forces the
    // case to exist; this makes its arrival visible.
    // 14 -> 15 on 2026-10-03: `chamfer`, the bevelled body CHAMFERSOLID makes.
    expect(kinds).toHaveLength(15);
  });

  it("⚠ and the pick points are not derived from the footprints", () => {
    // The control for `solidOutlineHit` above. If `onOutline` had been computed
    // from `solidFootprint`, both would agree on a wrong outline and the pick
    // test would be a restatement of the footprint test. A point well away from
    // every outline must NOT hit.
    for (const kind of kinds) {
      expect(
        solidOutlineHit(ORIGIN, 0, CASES[kind].primitive, { x: 1e4, y: 1e4 }, 0.5),
        `${kind} claims a hit 10,000 units away — the pick test proves nothing`,
      ).toBe(false);
    }
  });
});
