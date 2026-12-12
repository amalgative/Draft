import { expect, it } from "vitest";
// ⚠ The same escape hatch, for the same reason, as `dxfHatchOracle.test.ts`:
// this repo has NO `@types/node` and `tsconfig.json` is a DOM config. ⚠⚠ And
// `npm run build` is the ONLY gate that says so.
// @ts-expect-error no @types/node in this app tsconfig
import { readFileSync } from "node:fs";
import { importDxf } from "./dxfImport";
import { describePrivate, extractPath, privateJson } from "../testing/privateFixtures";
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dxf-wipeout-real.dxf"), extractPath("dxf-wipeout-real.expected.json")];

/**
 * ⚠⚠ **THE GEOMETRIC ORACLE FOR WIPEOUT IMPORT** — §7.6a, the last type on the
 * DXF priority order and the only one that was a genuine gap.
 *
 * ## Why it could not be built until 2026-08-13
 *
 * Draft had no masking primitive **and no draw order**. The second is the one
 * that mattered: a mask is DEFINED by being on top, and until that day the
 * screen painted in R-tree order and the plot in insertion order, so a mask
 * would have hidden an arbitrary subset of what it covered — and a different
 * subset after the drafter drew a line somewhere else. Importing the boundary as
 * ordinary linework, the other option, draws a rectangle where the drawing means
 * "hide what is under this": wrong in a different way, which is why it stayed
 * reported rather than being half-built.
 *
 * ## What makes this an oracle
 *
 * `draft-fixtures/dxf-wipeout-real.expected.json` was produced by **ezdxf 1.4.4**
 * reading the drawing. Nothing in this repo computed it — the same standard the
 * hatch, dimension and mleader imports were held to.
 *
 * ⚠ **The extraction was PROVEN faithful rather than assumed**: ezdxf reading
 * the 2.4 KB fixture returns boundaries identical to ezdxf reading the 30 MB
 * original — max disagreement **0.000000000000000**. A fixture that quietly lost
 * a group code would make this test agree with itself.
 *
 * ## ⚠⚠ The trap, and it is not a near miss
 *
 * The boundary in `14`/`24` is in IMAGE space, as fractions of −0.5 … +0.5, and
 * **its Y runs DOWN**. The world point is
 *
 *     insert + U·(x + 0.5) + V·(0.5 − y)
 *
 * derived by fitting candidates against ezdxf rather than read off a
 * specification. The obvious `V·(y + 0.5)` is out by **76.87 units — the whole
 * width of the image** — so it does not produce a subtly wrong mask, it produces
 * one somewhere else entirely. That is the good case. The two records are also
 * asymmetric in Y (a staple with a notch at one end), so a pure vertical mirror
 * would not pass either.
 *
 * ⚠⚠ **AND THE AREA CHECK DOES NOT CATCH IT — teeth-checked, not assumed.**
 * Reverting to `V·(y + 0.5)` fails the bounding-box and vertex assertions and
 * **passes the area one**, because the wrong transform TRANSLATES the mask
 * without deforming it: same shape, same area, 76.87 units away. This is the
 * hatch lesson again — there the complement failed area AND region while the
 * reversal failed area ONLY — and it is why the assertions below are three and
 * not one. **An area check alone would have shipped a mask sitting on the wrong
 * wall.**
 *
 * ## What the records actually are
 *
 * Both live inside the `plan` BLOCK on layer `-WIPEOUT`: 3.0-unit bands — a
 * wall's thickness — 76.9 and 95.6 long, staple-shaped with 8 distinct vertices,
 * lying over screened detail HATCH. Wall cleanup, which is what wipeouts are for
 * in an architectural set.
 */

const FIXTURE = extractPath("dxf-wipeout-real.dxf");

type Expected = { handle: string; layer: string; loop: [number, number][] };
// ⚠ Module level runs even when the suites below skip: an absent extract reads as empty here.
const expected = (privateJson("dxf-wipeout-real.expected.json") ?? []) as Expected[];

type Pt = { x: number; y: number };

function imported() {
  let n = 0;
  const res = importDxf(readFileSync(FIXTURE, "utf8"), () => `w${n++}`);
  return res;
}

/** Shoelace area — what a mask COVERS, which is the only thing a drafter sees. */
function area(loop: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i];
    const q = loop[(i + 1) % loop.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

function bbox(loop: readonly Pt[]) {
  const xs = loop.map((p) => p.x);
  const ys = loop.map((p) => p.y);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

const asPts = (loop: [number, number][]): Pt[] => loop.map(([x, y]) => ({ x, y }));

const masks = () => {
  const res = imported();
  // ⚠ Both records are inside a BLOCK definition, which is where real wipeouts
  // live — reading `entities` would find none and the test would pass vacuously
  // on an importer that dropped every one. This fixture puts them in ENTITIES so
  // the geometry can be measured; `dxfWipeoutOracle.test.ts` covers the block route.
  return [...res.entities].filter(
    (e): e is Extract<typeof e, { type: "hatch" }> => e.type === "hatch",
  );
};

describePrivate("§7.6a's WIPEOUT imports as a mask, against ezdxf", PRIVATE, () => {
  it("imports both records and reports nothing unsupported", () => {
    const res = imported();
    expect(masks()).toHaveLength(2);
    // ⚠ The whole point of the change: WIPEOUT was the last entry in this map.
    expect(Object.keys(res.unsupported)).not.toContain("WIPEOUT");
    expect(res.skipped ?? 0).toBe(0);
  });

  it("⚠⚠ each mask covers the region ezdxf says it does", () => {
    const got = masks();
    expected.forEach((want, i) => {
      const loop = got[i].loops[0];
      const wantPts = asPts(want.loop);
      // AREA, not vertices: the only thing that matters is what is hidden.
      expect(area(loop)).toBeCloseTo(area(wantPts), 6);
    });
  });

  it("⚠⚠ and lands where ezdxf says — the Y-down trap", () => {
    // The bounding box is what the `V·(y + 0.5)` mistake moves by 76.87 units.
    const got = masks();
    expected.forEach((want, i) => {
      const a = bbox(got[i].loops[0]);
      const b = bbox(asPts(want.loop));
      expect(a.minX).toBeCloseTo(b.minX, 6);
      expect(a.maxX).toBeCloseTo(b.maxX, 6);
      expect(a.minY).toBeCloseTo(b.minY, 6);
      expect(a.maxY).toBeCloseTo(b.maxY, 6);
    });
  });

  it("⚠ every vertex agrees, because a WIPEOUT has no curves to flatten", () => {
    // Unlike hatch, where 22 points against 26 is a legitimate difference: a
    // wipeout boundary is a polygon on both sides, so vertex-for-vertex is a
    // fair and much stronger comparison.
    const got = masks();
    expected.forEach((want, i) => {
      const loop = got[i].loops[0];
      expect(loop).toHaveLength(want.loop.length);
      loop.forEach((p, j) => {
        expect(p.x).toBeCloseTo(want.loop[j][0], 6);
        expect(p.y).toBeCloseTo(want.loop[j][1], 6);
      });
    });
  });

  it("⚠ they are 3.0-unit bands — a wall's thickness — not rectangles of nothing", () => {
    // A sanity check on the FIXTURE rather than the importer: if these ever stop
    // being wall-shaped, the thing being tested has changed.
    const got = masks();
    const sizes = got.map((m) => {
      const b = bbox(m.loops[0]);
      return [b.maxX - b.minX, b.maxY - b.minY].sort((x, y) => x - y);
    });
    expect(sizes[0][0]).toBeCloseTo(3.0, 6);
    expect(sizes[1][0]).toBeCloseTo(3.0, 6);
    // Staple-shaped: 8 distinct vertices, so the loop is not its own bounding box.
    got.forEach((m) => expect(m.loops[0]).toHaveLength(8));
  });

  it("⚠⚠ imports as a MASK, not as an ordinary filled hatch", () => {
    // Without this flag the region would plot as a solid block of ink — the
    // drawing would be worse than if the wipeout had been dropped.
    for (const m of masks()) {
      expect(m.mask).toBe(true);
      expect(m.patternName).toBe("SOLID");
    }
  });

  it("keeps its own layer, so an office can switch every mask off at once", () => {
    for (const m of masks()) expect(m.layerId).toBe("-WIPEOUT");
  });
});
