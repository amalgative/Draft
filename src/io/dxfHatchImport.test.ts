import { describe, expect, it } from "vitest";
import { importDxf } from "./dxfImport";

/**
 * DXF HATCH import (spec.md §13.2, §7.6).
 *
 * ⚠⚠ **Read from the ORDERED pair stream, and that is the whole design.**
 * A hatch's boundary paths are delimited by COUNTS — `91` paths, each with `93`
 * vertices or edges — and every path draws from the same `10`/`20` pools as the
 * seed points at the end and the hatch's own elevation point at the start.
 * Reconstructing that from `Record0.codes`, which flattens each code into one
 * list, means consuming several parallel lists in exact lockstep; one miscount
 * shifts every later path. **A hatch covering the wrong region still looks like
 * a hatch**, so that failure would not announce itself. `Record0` therefore
 * keeps its pairs in order and this case walks them.
 *
 * ⚠ **Scoped from real drawings, like the dimensions.** Across the two
 * architectural sheets: 1,086 boundary edges, **every one a LINE or a circular
 * ARC** — no elliptic arcs, no splines — and up to five paths per hatch, which
 * is islands. Draft's `loops` already means "first is the outer boundary, the
 * rest are islands", so islands need no new concept.
 *
 * ⚠⚠ **WHAT THIS FILE PROVES IS STRUCTURE, AND STRUCTURE IS NOT ENOUGH.** It
 * reaches every hatch in the ENTITIES section importing (6/6 and 1/1) with each
 * loop count equal to the `91` the file states — and a hatch covering the WRONG
 * REGION passes all of that. It shipped doing exactly that: clockwise arc edges
 * were read as a swap of codes 50 and 51 where DXF also stores the COMPLEMENT of
 * each angle, so a 4.8° arc became the 355.2° one going the other way and a wall
 * hatch of area 267 imported as 1538.
 * ⚠⚠ **The geometry is verified in `dxfHatchOracle.test.ts`**, against ezdxf
 * reading the same drawings — an outside implementation, which is the standard
 * the DIMENSION import was held to with the files' own group code 42.
 * ⚠ **The seed points are NOT that oracle and should not be tried again.** Two
 * separate reasons, both measured: adjacent hatch records in these files carry
 * IDENTICAL seeds, and — the one that settles it — of the three seeds in the
 * fixture drawings, TWO fall outside the boundary that ezdxf reads as well. A
 * seed-inside-the-loop check would have failed on a correct import.
 */

const dxf = (body: string) =>
  ["0", "SECTION", "2", "ENTITIES", body.trim(), "0", "ENDSEC", "0", "EOF"].join("\n");

const hatches = (text: string) =>
  importDxf(text, (() => { let n = 0; return () => `e${++n}`; })())
    .entities.filter((e) => e.type === "hatch") as unknown as Array<{
      patternName: string; patternScale: number; patternAngle: number;
      loops: { x: number; y: number }[][];
      // ⚠ §7.6's island mode, added when group 75 turned out never to be read.
      islandMode: string;
    }>;

/** A polyline-path hatch: `92` flag 2, `93` vertices, then 10/20 pairs. */
const polyPath = (pts: [number, number][]) =>
  ["92", "2", "72", "0", "73", "1", "93", String(pts.length),
   ...pts.flatMap(([x, y]) => ["10", String(x), "20", String(y)])].join("\n");

/** An edge path of straight LINE edges (`92` flag 1, each edge `72` = 1). */
const linePath = (pts: [number, number][]) =>
  ["92", "1", "93", String(pts.length),
   ...pts.flatMap(([x, y], i) => {
     const [nx, ny] = pts[(i + 1) % pts.length];
     return ["72", "1", "10", String(x), "20", String(y), "11", String(nx), "21", String(ny)];
   })].join("\n");

const hatch = (paths: string[], head: string[] = []) =>
  ["0", "HATCH", "8", "0",
   // ⚠ The hatch's OWN elevation point comes first and uses 10/20 too — the
   // reason a flattened code map cannot tell it from a boundary vertex.
   "10", "0", "20", "0", "30", "0",
   ...head,
   "91", String(paths.length), ...paths,
   // Seed points, which also use 10/20, AFTER the boundary data.
   "98", "1", "10", "5", "20", "5"].join("\n");

describe("DXF hatch import", () => {
  it("reads a polyline boundary path, ignoring the elevation and seed points", () => {
    const [h] = hatches(dxf(hatch([polyPath([[0, 0], [10, 0], [10, 10], [0, 10]])], ["2", "ANSI31", "70", "0"])));
    expect(h, "no hatch imported").toBeDefined();
    expect(h.loops).toHaveLength(1);
    // ⚠ The elevation point (0,0) and the seed (5,5) must NOT appear as vertices.
    const xs = h.loops[0].map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(0, 9);
    expect(Math.max(...xs)).toBeCloseTo(10, 9);
    expect(h.loops[0].length, "seed or elevation leaked into the loop").toBeLessThanOrEqual(5);
  });

  it("reads an EDGE path of lines — the common case in real drawings", () => {
    const [h] = hatches(dxf(hatch([linePath([[0, 0], [8, 0], [8, 6]])], ["2", "STEEL", "70", "0"])));
    expect(h.loops).toHaveLength(1);
    const ys = h.loops[0].map((p) => p.y);
    expect(Math.max(...ys)).toBeCloseTo(6, 9);
  });

  it("⚠⚠ keeps EVERY path — a hatch with islands is not a hatch with one loop", () => {
    // Up to five paths appear in the real sheets. Dropping the extras would fill
    // straight over the islands, which looks like a hatch and is the wrong one.
    const [h] = hatches(dxf(hatch([
      polyPath([[0, 0], [20, 0], [20, 20], [0, 20]]),
      polyPath([[5, 5], [10, 5], [10, 10], [5, 10]]),
    ], ["2", "ANSI37", "70", "0"])));
    expect(h.loops, "an island was dropped").toHaveLength(2);
  });

  it("⚠ group 70 = 1 is a SOLID fill, whatever group 2 says", () => {
    const [solid] = hatches(dxf(hatch([polyPath([[0, 0], [4, 0], [4, 4]])], ["2", "ANSI31", "70", "1"])));
    expect(solid.patternName).toBe("SOLID");
    const [pat] = hatches(dxf(hatch([polyPath([[0, 0], [4, 0], [4, 4]])], ["2", "ANSI31", "70", "0"])));
    expect(pat.patternName).toBe("ANSI31");
  });

  it("carries the pattern scale and angle, angle in RADIANS", () => {
    const [h] = hatches(dxf(hatch([polyPath([[0, 0], [4, 0], [4, 4]])],
      ["2", "ANSI31", "70", "0", "52", "90", "41", "2.5"])));
    expect(h.patternScale).toBeCloseTo(2.5, 9);
    expect(h.patternAngle).toBeCloseTo(Math.PI / 2, 9);
  });

  it("⚠ a hatch with no usable boundary imports as nothing rather than as empty", () => {
    // Two points cannot enclose anything. An empty hatch in the drawing would be
    // an object a drafter can select and never see.
    expect(hatches(dxf(hatch([polyPath([[0, 0], [1, 1]])], ["2", "ANSI31", "70", "0"])))).toEqual([]);
  });
});

/**
 * ⛔⛔ **GROUP 75, THE HATCH STYLE — never asked for, so every hatch from every
 * DXF came back `normal`.** A hatch with islands fills differently under
 * `outer`, so this is what is DRAWN rather than bookkeeping.
 *
 * ⚠⚠ **FOUND BY THE DWG READER DISAGREEING, AND THE DWG READER WAS RIGHT.** It
 * reports `outer` for 19 of 19 hatches in `basement.dwg` and 127 of 138 in
 * `6200-004`; this importer reported `normal` for all of them. **The FILE
 * settles it** — group 75 reads `1` on 19 of 19 and on 127 of 135.
 *
 * ⚠ *A twin is an oracle only where it is READING.* This importer had been the
 * reference for the DWG one all evening, and here it was the one at fault — the
 * same test that found four DWG defects (*a reader producing one value for
 * everything is not reading it*), pointed the other way.
 */
describe("⛔ §7.6's island mode comes from group 75", () => {
  const square = polyPath([
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ]);

  it.each([
    ["0", "normal", "odd parity — the reference application's default"],
    ["1", "outer", "the one 19 of 19 real hatches use"],
    ["2", "ignore", "islands filled through"],
  ])("⛔⛔ group 75 = %s reads as %s (%s)", (code, want) => {
    const [h] = hatches(dxf(hatch([square], ["2", "ANSI31", "70", "0", "75", code])));
    expect(h!.islandMode).toBe(want);
  });

  /**
   * ⚠⚠ **ABSENT IS `normal`, and that is a DEFAULT rather than an error.** It is
   * also exactly what the field read before this landed, which is why the defect
   * was invisible: **the wrong answer and the missing answer look identical.**
   */
  it("⚠⚠ a hatch with no group 75 is `normal` — the same value the bug produced", () => {
    const [h] = hatches(dxf(hatch([square], ["2", "ANSI31", "70", "0"])));
    expect(h!.islandMode).toBe("normal");
  });

  /**
   * ⚠ An unknown style code is `normal` rather than a throw: §7.6 defines three
   * and a file naming a fourth is still a drawing a drafter wants opened.
   */
  it("⚠ an out-of-range style falls back to normal", () => {
    const [h] = hatches(dxf(hatch([square], ["2", "ANSI31", "70", "0", "75", "9"])));
    expect(h!.islandMode).toBe("normal");
  });
});
