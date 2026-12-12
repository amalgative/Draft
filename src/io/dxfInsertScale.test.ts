import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importDxf } from "./dxfImport";
import { flattenBlockRef } from "../engine/scene/blockGeometry";
import type { BlockDefinition } from "../engine/scene/block";
import { entityBounds, type BlockRefEntity, type Entity } from "../engine/scene/entity";
import { corpusPath, realName, withPrivate } from "../testing/privateFixtures";

/**
 * ⚠⚠ **DRAFT READ DXF CODE 41 AND APPLIED IT TO BOTH AXES, SO EVERY MIRRORED
 * BLOCK REFERENCE ARRIVED ROTATED.**
 *
 * A uniform negative scale is a rotation by π, so a reference stored `-1/1` — a
 * reflection — came in as `-1/-1`, which is the same block turned upside down.
 * **76 of the references in the real drawings are mirrors**, and every one of
 * them was wrong on screen with nothing said.
 *
 * §7.4's `scale` is per-axis since 2026-09-05, so both factors are now read.
 *
 * ⚠ **This file replaces one that counted the defect.** That counter was
 * correct while the narrowing existed and became noise the moment it did not —
 * what remains unrepresentable is DXF code 43, the Z factor, which has nowhere
 * to go in a 2D affine and is invisible in anything Draft draws unless a
 * definition holds a §16.9 solid. **Warning on it would have fired on 94 of 137
 * references in one of the real files, which is the density that gets a warning
 * switched off.** Testing that the import is RIGHT is worth more than counting
 * how often it was wrong.
 */
const insert = (name: string, sx: number, sy: number, sz = 1): string =>
  ["0", "INSERT", "8", "0", "2", name, "10", "0", "20", "0",
   "41", String(sx), "42", String(sy), "43", String(sz)].join("\n");

const dxf = (body: string): string =>
  ["0", "SECTION", "2", "ENTITIES", body, "0", "ENDSEC", "0", "EOF"].join("\n");

const refsIn = (text: string) => {
  let n = 0;
  const r = importDxf(text, () => `e${n++}` as never) as unknown as {
    entities: { type: string; scale?: { x: number; y: number } }[];
  };
  return r.entities.filter((e) => e.type === "blockref");
};

describe("both scale factors are read", () => {
  it("⚠⚠ a MIRROR arrives mirrored, not rotated", () => {
    const [ref] = refsIn(dxf(insert("A", -1, 1)));
    // -1/-1 would be a rotation by π: the same block, upside down, in the wrong
    // place. -1/1 is a reflection. They are not the same drawing.
    expect(ref.scale).toEqual({ x: -1, y: 1 });
  });

  it("a uniform factor still reaches both axes", () => {
    expect(refsIn(dxf(insert("A", 2, 2)))[0].scale).toEqual({ x: 2, y: 2 });
  });

  it("⚠ an absent 42 means ONE, not 'the same as 41'", () => {
    // DXF defaults 41/42/43 to 1 independently, so `41=2` alone is 2/1 — a
    // genuine non-uniform scale. Defaulting the missing axis to the X factor
    // reads a mirror as uniform, which is how the counter this file replaced
    // came to report zero on a drawing with seven.
    const only41 = ["0", "INSERT", "8", "0", "2", "A", "10", "0", "20", "0", "41", "2"].join("\n");
    expect(refsIn(dxf(only41))[0].scale).toEqual({ x: 2, y: 1 });
  });

  it("an insert with no scale codes at all is 1/1", () => {
    const bare = ["0", "INSERT", "8", "0", "2", "A", "10", "0", "20", "0"].join("\n");
    expect(refsIn(dxf(bare))[0].scale).toEqual({ x: 1, y: 1 });
  });

  it("⚠ a differing Z is dropped rather than smuggled into X or Y", () => {
    // A block reference is a 2D placement (§16.1) and `Mat` is a 2D affine, so
    // code 43 has nowhere to go. What matters is that it does not corrupt the
    // two factors that do.
    expect(refsIn(dxf(insert("A", 2, 3, 9)))[0].scale).toEqual({ x: 2, y: 3 });
  });
});


/**
 * ⚠⚠ **THE REPORT THAT STOOD HERE IS GONE, because the shape is right now.**
 *
 * `blockScaleUneven` counted every INSERT with a different positive factor on
 * each axis, because Draft DREW one factor on both — `transformEntityBy`
 * decomposed with `Math.hypot` and a `{x:2, y:1}` reference arrived the wrong
 * SHAPE. `transformEntityParts` draws the stretch since 2026-09-23, so the count
 * would now be a warning about nothing. Testing that the import is RIGHT is
 * worth more than counting how often it was wrong — this file's own rule, above.
 *
 * ⚠ So the test is end to end: a DXF block holding a unit CIRCLE, inserted
 * `41=2, 42=1`, must DRAW an ellipse two wide and one tall — through the reader,
 * the stored per-axis scale and the one walk every surface draws with.
 */
describe("an unequal POSITIVE scale arrives the right SHAPE, and is not reported", () => {
  const withBlock = (insertBody: string): string =>
    [
      "0", "SECTION", "2", "BLOCKS",
      "0", "BLOCK", "2", "C", "10", "0", "20", "0",
      "0", "CIRCLE", "8", "0", "10", "0", "20", "0", "40", "1",
      "0", "ENDBLK",
      "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES", insertBody, "0", "ENDSEC", "0", "EOF",
    ].join("\n");

  const drawn = (text: string) => {
    let n = 0;
    const r = importDxf(text, () => `e${n++}` as never) as unknown as {
      entities: Entity[];
      blocks: BlockDefinition[];
    };
    const ref = r.entities.find((e): e is BlockRefEntity => e.type === "blockref")!;
    return { result: r, parts: flattenBlockRef(ref, (id) => r.blocks.find((b) => b.id === id)) };
  };

  it("⚠⚠ a circle inserted 2 by 1 draws as an ELLIPSE 2 wide and 1 tall", () => {
    const { parts } = drawn(withBlock(insert("C", 2, 1)));
    expect(parts.map((p) => p.type)).toEqual(["ellipse"]);
    const b = entityBounds(parts[0]);
    // ⚠ The height is what separates the answers: the old uniform 2 drew it 4 tall.
    expect(b.maxX - b.minX).toBeCloseTo(4, 9);
    expect(b.maxY - b.minY).toBeCloseTo(2, 9);
  });

  it("⚠ and nothing reports it — the field that counted it is gone", () => {
    const { result } = drawn(withBlock(insert("C", 2, 1)));
    expect("blockScaleUneven" in result).toBe(false);
  });
});

/**
 * ⚠ Against the real drawings, which is where the defect lived. Skipped when
 * the corpus is absent — it is megabytes and not in the repo — and registered in
 * `siblingRepoNames`' UNCOVERED list with that reason, because **a skip is a
 * negative that reports as green.** The synthetic cases above exercise every
 * branch and do not skip.
 */
const CORPUS = corpusPath();

/**
 * ⚠⚠ **A SKIP CONFLATES TWO THINGS, AND ONE OF THEM IS A DEFECT.** "The corpus
 * is not on this machine" is legitimate and must not fail a clean checkout.
 * "The corpus is here and the file is gone" is a rename or a deletion, and it
 * retires the block below in silence — leaving the belief behind with nothing
 * checking it.
 *
 * ⚠ This test NEVER skips, so it is what separates them. Added alongside the
 * same seal on `amdrRoundTrip.test.ts`, which reads the same corpus.
 *
 * ⚠ It names all THREE files rather than the one in the `skipIf`: the block
 * reads three, so `basement_v1` alone being present is enough to start it and
 * then fail inside `readFileSync` on either of the others.
 */
it("⚠ the corpus is wholly absent, or it holds every file this reads — never half", () => {
  if (!existsSync(CORPUS)) return;
  for (const f of ["basement_v1.dxf", realName("6200-004 GUEST ROOM.dxf"), "Amalagtive_template.dxf"]) {
    expect(existsSync(CORPUS + f), `${CORPUS} exists but ${f} does not — renamed or deleted?`).toBe(true);
  }
});

withPrivate([CORPUS + "basement_v1.dxf"]).describe("⚠⚠ the real drawings", () => {
  for (const [file, mirrors] of [
    ["basement_v1.dxf", 6],
    [realName("6200-004 GUEST ROOM.dxf"), 18],
    ["Amalagtive_template.dxf", 0],
  ] as const) {
    it(`${file}: ${mirrors} model-space references arrive mirrored`, () => {
      const refs = refsIn(readFileSync(CORPUS + file, "utf8") as string);
      const uneven = refs.filter((e) => e.scale && e.scale.x !== e.scale.y);
      expect(uneven).toHaveLength(mirrors);
      // ⚠ Every one is a MIRROR — magnitudes equal — and not a squash. Confirmed
      // independently with `ezdxf`: zero squashed references exist in any of the
      // three drawings.
      for (const e of uneven) expect(Math.abs(e.scale!.x)).toBe(Math.abs(e.scale!.y));
    }, 60_000); // ⚠ parses a real DXF corpus; measured 4470ms, so the 5s DEFAULT left 1.12x and the suite went red when ONE unrelated test file was added. See arrangementLongSegment.test.ts's commit.
  }
});
