import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importDxf } from "./dxfImport";
import { importDwg } from "./dwgImport";
import { corpusPath, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ **A HATCH CARRIES ITS OWN PATTERN, AND THE READER THREW IT AWAY.**
 *
 * `unknownPatterns` records that **219 of 329 hatches across the five real
 * drawings** print as a solid black blob, because the reader matched the pattern
 * NAME against Draft's shipped library and nothing else. Every one of those
 * hatches arrived with the geometry needed to draw it correctly — family angles,
 * offsets and dashes — sitting in the same record.
 *
 * ⚠ These test the WIRING, not the converter. `dxfHatchPattern.test.ts` already
 * proves the normalisation against the raw groups and against the DWG twin; what
 * nothing proved is that `importDxf` calls it and puts the answer somewhere. A
 * converter with no caller passes every test it has.
 */
const CORPUS = corpusPath();
const REAL = `${CORPUS}basement_v1.dxf`;
const read = () => importDxf(readFileSync(REAL, "utf8") as string, (() => {
  let n = 0;
  return () => `e${++n}`;
})());

withPrivate([REAL]).describe("⛔ an imported drawing carries the patterns it defines", () => {
  it("⛔ carries ANSI37 and STEEL, which the file defines and the library may not", () => {
    const r = read();
    const names = r.patterns.map((p) => p.name.toUpperCase()).sort();
    expect(names, "one row per distinct pattern").toEqual([...new Set(names)]);
    expect(names).toContain("ANSI37");
    expect(names).toContain("STEEL");
  });

  it("⛔ every carried pattern is DRAWABLE, which is the whole point", () => {
    // A pattern in the store that generates no lines is a solid blob wearing a
    // name — the defect this carries the definitions to avoid.
    const r = read();
    expect(r.patterns.length).toBeGreaterThan(0);
    for (const p of r.patterns) {
      expect(p.lines.length, `${p.name} has no families`).toBeGreaterThan(0);
      for (const l of p.lines) {
        expect(Math.abs(l.deltaY), `${p.name} has a family with no spacing`).toBeGreaterThan(1e-9);
        expect(Number.isFinite(l.angle)).toBe(true);
        expect(Number.isFinite(l.origin.x) && Number.isFinite(l.origin.y)).toBe(true);
      }
    }
  });

  it("⚠ SOLID fills define no pattern", () => {
    // Group 70 = 1. They have no definition block at all, so a row named SOLID
    // would be an empty pattern that the renderer would then prefer to its own
    // solid fill — a regression dressed as a feature.
    const r = read();
    expect(r.patterns.map((p) => p.name.toUpperCase())).not.toContain("SOLID");
  });

  it("⛔ the carried ANSI37 is the crosshatch, at the angles it should be", () => {
    // Presence is cheap; a store full of wrong geometry passes every check that
    // only counts rows.
    const r = read();
    const a = r.patterns.find((p) => p.name.toUpperCase() === "ANSI37")!;
    expect(a).toBeDefined();
    expect(a.lines).toHaveLength(2);
    expect(Math.abs(a.lines[0].deltaY)).toBeCloseTo(Math.abs(a.lines[1].deltaY), 12);

    /**
     * ⛔⛔ **THE ABSOLUTE ANGLES, not the difference between them.** A first
     * draft asserted only that the two families are 90° apart, and a mutant that
     * passed the pattern angle in RADIANS where the converter takes DEGREES
     * SURVIVED it: a wrong pattern angle turns every family by the SAME amount,
     * so their difference — and their spacings — are exactly as correct as
     * before. The test was invariant to the one thing it was meant to catch.
     */
    const angles = a.lines.map((l) => l.angle).sort((x, y) => x - y);
    expect(angles[0]).toBeCloseTo(45, 6);
    expect(angles[1]).toBeCloseTo(135, 6);
  });

  it("⚠ a description is empty from this door, and that is the format", () => {
    // A DXF hatch carries a pattern name and no prose. `.pat` is the only door
    // that supplies one, so an empty string here is not a miss.
    for (const p of read().patterns) expect(p.description).toBe("");
  });
});

/**
 * ⛔⛔ **The wiring, without the corpus.** Everything above needs the real drawing
 * and skips without it — so if that directory ever goes, the only test that the
 * reader CALLS the converter goes with it and the suite still reports green.
 *
 * ⚠ This half is synthetic and never skips. It is deliberately not a second copy
 * of the conversion tests: it asks only whether `importDxf` reaches the collector
 * and puts the answer on its result, which is the seam a converter with no caller
 * passes every test it has.
 */
describe("⛔ the wiring, on a synthetic file that never skips", () => {
  const ids = () => {
    let n = 0;
    return () => `e${++n}`;
  };

  /** One HATCH record: a closed square boundary, then whatever definition. */
  const hatch = (name: string, defn: readonly string[], solidFlag = "0"): string[] => [
    "0", "HATCH", "8", "0",
    "10", "0.0", "20", "0.0", "30", "0.0",
    "2", name,
    "70", solidFlag, "71", "0",
    "91", "1",
    // One closed polyline boundary: 92 bit 1 is external, bit 2 is polyline.
    "92", "3", "72", "0", "73", "1", "93", "4",
    "10", "0.0", "20", "0.0",
    "10", "10.0", "20", "0.0",
    "10", "10.0", "20", "10.0",
    "10", "0.0", "20", "10.0",
    "97", "0",
    "75", "1", "76", "1",
    "52", "0.0", "41", "1.0", "77", "0",
    "78", String(defn.length / 10),
    ...defn,
  ];

  const dxf = (...records: string[][]): string =>
    ["0", "SECTION", "2", "ENTITIES", ...records.flat(), "0", "ENDSEC", "0", "EOF"].join("\n");

  /**
   * A family at 45° spaced 0.125 apart.
   *
   * ⛔⛔ **Groups 45/46 are the offset along the WORLD axes, not along and
   * perpendicular to the line** — so a 0.125 perpendicular spacing at 45° is
   * written `(−0.125·sin45, 0.125·cos45)`. A first draft of this fixture wrote
   * `45=0, 46=0.125` as though they were along/perp, got 0.0884 back, and the
   * number was the converter being right about the format.
   */
  const D = 0.125;
  const S = Math.SQRT1_2;
  const ONE = [
    "53", "45.0",
    "43", "0.0", "44", "0.0",
    "45", String(-D * S), "46", String(D * S),
  ];

  it("⛔ importDxf reaches the collector and carries what it returns", () => {
    const r = importDxf(dxf(hatch("MYPAT", ONE)), ids());
    expect(r.patterns, "the reader never called the converter").toHaveLength(1);
    expect(r.patterns[0].name).toBe("MYPAT");
    expect(r.patterns[0].lines).toHaveLength(1);
    expect(r.patterns[0].lines[0].angle).toBeCloseTo(45, 9);
    expect(Math.abs(r.patterns[0].lines[0].deltaY)).toBeCloseTo(D, 12);
  });

  it("⚠ a hatch with no definition block carries no pattern", () => {
    // The refusal that makes a SOLID fill harmless without any name check.
    expect(importDxf(dxf(hatch("BARE", [])), ids()).patterns).toEqual([]);
  });

  it("⚠ a SOLID fill carries no pattern even when it names one", () => {
    expect(importDxf(dxf(hatch("SOLID", ONE, "1")), ids()).patterns).toEqual([]);
  });

  it("⛔ one pattern placed twice collapses to a single row", () => {
    const r = importDxf(dxf(hatch("MYPAT", ONE), hatch("MYPAT", ONE)), ids());
    expect(r.patterns.length, "one name, one row").toBe(1);
  });

  it("⚠ two DIFFERENT patterns both arrive", () => {
    // Vacuity for the test above: collapsing everything to one row would pass it.
    const other = ["53", "0.0", "43", "0.0", "44", "0.0", "45", "0.0", "46", "0.25"];
    const r = importDxf(dxf(hatch("MYPAT", ONE), hatch("OTHER", other)), ids());
    expect(r.patterns.map((p) => p.name).sort()).toEqual(["MYPAT", "OTHER"]);
  });
});

/**
 * ⛔⛔ **BOTH IMPORTERS, END TO END, ON ONE DRAWING SAVED TWO WAYS.**
 *
 * `dwgImport.test.ts`'s twin compares the two doors at the CONVERTER — it hands
 * each door's definition to the shared function and checks the answers match.
 * This runs the whole of `importDwg` and the whole of `importDxf` on
 * `basement.dwg` and `basement_v1.dxf` and compares what each RESULT carries, so
 * it also asks the question the converter twin cannot: **does each importer
 * populate the field at all?** `importDwg` returned no patterns whatsoever until
 * this commit, and the converter twin was green throughout.
 *
 * ⚠ It inherits the converter twin's limit and does not repair it: both doors
 * still normalise through one function, so a uniform error inside it moves both
 * sides together. What this adds is the WIRING, not independent corroboration of
 * the conversion.
 */
const DWG = `${CORPUS}basement.dwg`;

withPrivate([DWG, REAL]).describe("⛔ both importers agree on one drawing", () => {
  it("⛔ the DWG and DXF of one drawing carry the same patterns", () => {
    let n = 0;
    const id = () => `e${++n}`;
    const dwg = importDwg(new Uint8Array(readFileSync(DWG) as Uint8Array), id);
    expect(dwg, "the DWG would not open").not.toBeNull();
    const dxf = importDxf(readFileSync(REAL, "utf8") as string, id);

    const names = (ps: readonly { name: string }[]) => ps.map((p) => p.name.toUpperCase()).sort();
    // Vacuity: two empty lists agree, and a door that collects nothing gives one.
    expect(dwg!.patterns.length, "the DWG door carried no pattern").toBeGreaterThan(0);
    expect(names(dwg!.patterns)).toEqual(names(dxf.patterns));

    for (const a of dwg!.patterns) {
      const b = dxf.patterns.find((x) => x.name.toUpperCase() === a.name.toUpperCase())!;
      expect(b, a.name).toBeDefined();
      expect(a.lines.length, `${a.name} family count`).toBe(b.lines.length);
      for (let i = 0; i < a.lines.length; i++) {
        // ⚠ Bits against decimal text, so about a float rather than to the bit.
        expect(a.lines[i].angle, `${a.name}[${i}] angle`).toBeCloseTo(b.lines[i].angle, 6);
        expect(a.lines[i].deltaY, `${a.name}[${i}] spacing`).toBeCloseTo(b.lines[i].deltaY, 6);
        expect(a.lines[i].deltaX, `${a.name}[${i}] shift`).toBeCloseTo(b.lines[i].deltaX, 6);
      }
    }
  });
});
