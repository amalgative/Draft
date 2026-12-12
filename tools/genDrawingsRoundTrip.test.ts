import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig
import { readFileSync } from "node:fs";
import { importDxf } from "../src/io/dxfImport";
import { corpusPath, withPrivate } from "../src/testing/privateFixtures";

/**
 * ⚠⚠ **The generated corpus must READ BACK.** A test drawing Draft's own
 * importer rejects is worthless as a fixture and is a defect in the exporter
 * that wrote it — these files are produced by `exportDxf`, so this is a
 * round-trip test of Draft as much as a check on the corpus.
 *
 * ⚠ Generated because real drawings CANNOT reach these axes. Measured across
 * `basement_v1.dxf`, `Amalagtive_template.dxf` and `6200-004 GUEST ROOM.dxf`:
 * **10,194 splines, every one degree 3, not one rational.** No corpus drawn
 * from drawings will ever exercise the rational quotient rule or a degree that
 * is not three, however large it grows.
 *
 * ⚠ Skips when the folder is absent, which is every machine but this one —
 * declared here rather than discovered, and the reason the corpus itself is not
 * checked in is that it is 33 KB of DXF that only these files read.
 */
const DIR = corpusPath().replace(/\/$/, "");
const FILES = [
  "gen-rational-splines",
  "gen-spline-degrees",
  "gen-bulge-sweep",
  "gen-scale-sweep",
  "gen-far-from-origin",
  "gen-regions",
  "gen-degenerate",
] as const;

/** ⚠ `importDxf(text, nextId)` — the id generator is not optional. */
let n = 0;
const read = (name: string) =>
  importDxf(readFileSync(`${DIR}/${name}.dxf`, "utf8") as string, () => `g${++n}`);

const describeIf = withPrivate([`${DIR}/${FILES[0]}.dxf`]).describe;

describeIf("the generated corpus reads back through Draft's own importer", () => {
  it.each(FILES)("%s imports without refusing", (name) => {
    const r = read(name);
    // ⚠ Entities, not merely "no throw". An importer that silently produced
    // nothing would pass a try/catch and fail the drawing.
    expect(r.entities.length).toBeGreaterThan(0);
  });

  it("⚠⚠ the rational file really carries WEIGHTS — the axis no real drawing has", () => {
    const r = read("gen-rational-splines");
    const splines = r.entities.filter((e) => e.type === "spline") as {
      nurbs?: { degree: number; weights?: number[] };
    }[];
    expect(splines.length).toBeGreaterThan(4);
    const rational = splines.filter((s) => s.nurbs?.weights?.some((w) => Math.abs(w - 1) > 1e-12));
    expect(rational.length).toBeGreaterThan(3);
    // And a genuinely wide weight spread, not a token 0.7.
    const all = rational.flatMap((s) => s.nurbs!.weights!);
    expect(Math.max(...all) / Math.min(...all)).toBeGreaterThan(1e5);
  });

  it("⚠ the degree file spans degrees a real drawing never contains", () => {
    const r = read("gen-spline-degrees");
    const degrees = new Set(
      (r.entities.filter((e) => e.type === "spline") as { nurbs?: { degree: number } }[])
        .map((s) => s.nurbs?.degree)
        .filter((d): d is number => d !== undefined),
    );
    expect(degrees.size).toBeGreaterThanOrEqual(5);
    expect([...degrees].some((d) => d !== 3)).toBe(true);
  });

  it("⚠ the bulge sweep contains REFLEX arcs, where 9 of 22 kernel bulges were wrong", () => {
    const r = read("gen-bulge-sweep");
    const bulges = (r.entities.filter((e) => e.type === "polyline") as {
      vertices: { bulge?: number }[];
    }[]).flatMap((p) => p.vertices.map((v) => v.bulge ?? 0));
    expect(bulges.some((b) => Math.abs(b) > 1)).toBe(true);
    expect(bulges.some((b) => b < -1)).toBe(true);
  });
});
