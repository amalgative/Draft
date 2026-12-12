import { describe, expect, it } from "vitest";
import { importDxf } from "./dxfImport";

/**
 * DXF DIMENSION import (spec.md §13.2, §8.5).
 *
 * ⚠⚠ **The scope came from REAL DRAWINGS, not from the specification's list of
 * seven kinds.** Every DIMENSION in the real architectural sets supplied — 99
 * across two sheets — carries group code 70 of `32` or `160`. Both are dimension
 * type **0, rotated linear**: 32 is the block-reference bit that R13+ always
 * sets, and 128 is user-positioned text. Not one angular, radial, diameter or
 * ordinate dimension between them. So linear is what is built; aligned comes
 * with it because it shares every field.
 *
 * ⚠⚠ **Reading code 70 WHOLE is what made these files import zero dimensions.**
 * The low three bits are the type and 32/64/128 are flags, so an unmasked read
 * yields 32 — not a dimension type at all — and every dimension fell through to
 * `unsupported`. That is a one-character defect that loses the measured content
 * of an architectural sheet, and nothing about the file looks wrong when it
 * happens: `unsupported` reports DIMENSION honestly, so it reads as "Draft
 * cannot do dimensions" rather than as a masking bug.
 *
 * ✅ **Verified against the files' own arithmetic, not only against mine.** DXF
 * records the measured value in code 42. Pairing every DIMENSION in the
 * ENTITIES section with the imported entity, the computed `measurement` agreed
 * on **95 of the 95** that state one (65/65 and 30/30; four state none, which
 * is legal). That is an independent source — the reference application measured
 * it — rather than this importer checking its own sums.
 */

/** A DXF with an ENTITIES section holding `body`. */
const dxf = (body: string) =>
  ["0", "SECTION", "2", "ENTITIES", body.trim(), "0", "ENDSEC", "0", "EOF"].join("\n");

/** One DIMENSION record. `flags` is group 70 — the type PLUS its flag bits. */
const dim = (flags: number, extra: string[] = []) =>
  [
    "0", "DIMENSION",
    "8", "0",
    // 10 is a point on the dimension LINE; 13/14 are the measured origins.
    "10", "5", "20", "40",
    "13", "10", "23", "20",
    "14", "34", "24", "60",
    "70", String(flags),
    ...extra,
  ].join("\n");

const dims = (text: string) =>
  importDxf(text, (() => { let n = 0; return () => `e${++n}`; })())
    .entities.filter((e) => e.type === "dimension") as unknown as Array<{
      dimType: string; axis?: string; measurement: number; textOverride?: string;
      origin1: { x: number; y: number }; origin2: { x: number; y: number };
      linePoint: { x: number; y: number };
    }>;

describe("DXF linear dimensions import", () => {
  it("⚠⚠ masks group 70 — 32 is the block-reference BIT, not a type", () => {
    // The whole defect in one assertion: unmasked, 32 is no known type and the
    // dimension is dropped as unsupported.
    const [d] = dims(dxf(dim(32, ["50", "0"])));
    expect(d, "a rotated linear dimension was dropped").toBeDefined();
    expect(d.dimType).toBe("linear");
  });

  it("takes the axis from the dimension line's ANGLE, not from the origins", () => {
    /**
     * ⚠ The origins here differ in BOTH x and y — which is ordinary — so deriving
     * the axis by comparing them would be a coin toss. Code 50 is the answer:
     * 0° measures X, 90° measures Y.
     */
    const [h] = dims(dxf(dim(32, ["50", "0"])));
    expect(h.axis).toBe("horizontal");
    expect(h.measurement).toBeCloseTo(24, 9); // |34 − 10|

    const [v] = dims(dxf(dim(32, ["50", "90"])));
    expect(v.axis).toBe("vertical");
    expect(v.measurement).toBeCloseTo(40, 9); // |60 − 20|
  });

  it("reads 13/14 as the measured points and 10 as the dimension LINE", () => {
    // Draft stores the line POINT rather than an offset, as its own placement
    // does, so the drag stays meaningful when the baseline later moves.
    const [d] = dims(dxf(dim(32, ["50", "0"])));
    expect(d.origin1).toEqual({ x: 10, y: 20 });
    expect(d.origin2).toEqual({ x: 34, y: 60 });
    expect(d.linePoint).toEqual({ x: 5, y: 40 });
  });

  it("⚠ 160 is the same linear dimension with user-positioned text", () => {
    // 128 + 32. Three of the real dimensions carry it; reading 70 whole would
    // drop those too, and for a second reason.
    const [d] = dims(dxf(dim(160, ["50", "0"])));
    expect(d.dimType).toBe("linear");
    expect(d.axis).toBe("horizontal");
  });

  it("aligned measures the true distance, and carries no axis", () => {
    const [d] = dims(dxf(dim(33)));
    expect(d.dimType).toBe("aligned");
    expect(d.axis).toBeUndefined();
    expect(d.measurement).toBeCloseTo(Math.hypot(24, 40), 9);
  });

  it("⚠⚠ reads the two-line angular — and still REFUSES Draft's own 0.6.5 type 2, and counts it", () => {
    /**
     * ⚠⚠ **This test refused 2, 3, 4 and 6 until 2026-10-02, and 2 until
     * 0.6.7.** Each kind is read once an INDEPENDENT witness exists for its
     * groups: ezdxf 1.4.4's own builders, whose records
     * `dxfDimensionKindsImport.test.ts` and `dxfDimensionAngles.test.ts` read
     * and compare with ezdxf's readings and with the geometry. The TWO-LINE
     * angular's witness is `add_angular_dim_2l`: 13→14 the first line, 15→10
     * the second, 16 the arc point.
     *
     * What stays refused is the record Draft's own writer produced up to 0.6.5,
     * a 3-point angular under type 2 with its vertex in 10 AND 15 — no second
     * line, and no arc point to choose the sweep. Unsupported REPORTS it,
     * which is §13.2's rule.
     */
    const ids = () => { let n = 0; return () => `e${++n}`; };
    // Lines y = 0 and y = x through (100, 0); the arc point between them.
    const [d] = dims(dxf(["0", "DIMENSION", "8", "0", "70", "34",
      "13", "100", "23", "0", "14", "120", "24", "0",
      "15", "100", "25", "0", "10", "110", "20", "10",
      "16", "108", "26", "4"].join("\n")));
    expect(d?.dimType).toBe("angular");
    expect(d!.measurement).toBeCloseTo(Math.PI / 4, 12);

    const legacy = importDxf(dxf(["0", "DIMENSION", "8", "0", "70", "162", "42", "0.7853981633974483",
      "10", "100", "20", "0", "11", "106", "21", "3",
      "13", "110", "23", "0", "14", "107", "24", "7", "15", "100", "25", "0"].join("\n")), ids());
    expect(legacy.entities.filter((e) => e.type === "dimension"), "a 0.6.5 type 2 was invented").toEqual([]);
    expect(legacy.unsupported.get("DIMENSION"), "a 0.6.5 type 2 went unreported").toBe(1);
  });

  it("⚠ `<>` means 'just the measurement' and must NOT become an override", () => {
    // Draft spells that as an ABSENT textOverride — an empty/─present one is a
    // deliberately blank dimension, so passing `<>` through would suppress the
    // number on every ordinary dimension in the file.
    const [plain] = dims(dxf(dim(32, ["50", "0", "1", "<>"])));
    expect(plain.textOverride).toBeUndefined();

    const [noted] = dims(dxf(dim(32, ["50", "0", "1", "EQ"])));
    expect(noted.textOverride).toBe("EQ");
  });
});
