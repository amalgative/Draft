import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see pluralRule.test.ts
import { writeFileSync, unlinkSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { importDxf } from "./dxfImport";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type Entity } from "../engine/scene/entity";
import { makeDimensionFields, type DimType } from "../engine/scene/dimension";
import { measureDimension } from "../engine/dimension/geometry";
import { radialRayEnds } from "../engine/dimension/radialGeometry";
import { dimensionPicture } from "../engine/export/dimensionPicture";

/**
 * ⛔⛔ **DXF's angular, radius, diameter and ordinate dimensions INTO Draft —
 * read from records an independent implementation wrote, and Draft's own
 * written back in.**
 *
 * ⚠⚠ Until 2026-10-02 these four kinds were refused and counted, because nobody
 * had a file holding one and guessing their groups from the specification is
 * how a wrong drawing imports quietly. They still have no file from the
 * reference application behind them. What they have now is a witness that is
 * not Draft: the records below were written by **ezdxf 1.4.4's own builders**
 * (`add_linear_dim`, `add_aligned_dim`, `add_angular_dim_3p`, `add_radius_dim`,
 * `add_diameter_dim`, `add_ordinate_x_dim`/`_y_dim`), lifted VERBATIM, with
 * ezdxf's own reading of each beside it. Draft's reader is compared with
 * ezdxf's reading, never with Draft's writer.
 *
 * ⚠ The extraction is proved faithful: with ezdxf installed, the first test
 * has ezdxf read this file's fixture and requires the same answers it gave
 * when it wrote them — so a record that lost a group in the lifting cannot
 * make the rest agree with itself.
 *
 * ⚠⚠ **And the round trip, which used to prove nothing.** `dxfR2000.test.ts`
 * asked only that SOME dimension came back. The writer put every linear
 * dimension's 10 on its second ORIGIN rather than on its line, and this reader
 * takes 10 as the line — so every linear dimension came back with its line
 * moved onto its own origin, and a vertical one (written with angle 0) came
 * back horizontal. Neither was noticed, because the reader and writer were
 * only ever compared with each other through "a dimension exists".
 */

type XY = { x: number; y: number };
type EzReading = {
  type: number;
  p10: number[];
  p11: number[];
  p13: number[] | null;
  p14: number[] | null;
  p15: number[] | null;
  measurement: number | number[];
};

/**
 * Generated 2026-10-02 by ezdxf 1.4.4 (`doc = ezdxf.new("R2000", setup=True)`):
 * linear `base=(5,80) p1=(10,20) p2=(34,60) angle=90`; aligned `p1=(0,0)
 * p2=(30,40) distance=10`; angular `base=(107,7) center=(100,0) p1=(110,0)
 * p2=(100,10)`; reflex `base=(194,-8) center=(200,0) p1=(200,10) p2=(210,0)`;
 * radius `center=(60,20) radius=10 angle=30`; inside `center=(0,100) radius=10
 * angle=120 location=(-2,103)`; diameter `center=(100,20) radius=10
 * angle=200`; ordinates `feature_location=(20,60) origin=(5,3)`, offsets
 * `(0,10)` and `(10,0)`. Each rendered, saved, its record copied as written.
 */
const EZDXF_RECORDS: { label: string; record: [number, string][]; ezdxf: EzReading }[] = [
  {
    label: "linear",
    record: [[5, "8A"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D1"], [3, "EZDXF"], [10, "5.0"], [20, "20.0"], [30, "0.0"], [11, "4.775"], [21, "40.0"], [31, "0.0"], [70, "32"], [71, "5"], [1, "<>"], [100, "AcDbAlignedDimension"], [13, "10.0"], [23, "20.0"], [33, "0.0"], [14, "34.0"], [24, "60.0"], [34, "0.0"], [50, "90.0"], [100, "AcDbRotatedDimension"]],
    ezdxf: { type: 32, p10: [5.0, 20.0], p11: [4.775, 40.0], p13: [10.0, 20.0], p14: [34.0, 60.0], p15: null, measurement: 40.0 },
  },
  {
    label: "aligned",
    record: [[5, "99"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D2"], [3, "EZDXF"], [10, "-8.0"], [20, "6.0"], [30, "0.0"], [11, "6.820000000000002"], [21, "26.135"], [31, "0.0"], [70, "32"], [71, "5"], [1, "<>"], [100, "AcDbAlignedDimension"], [13, "0.0"], [23, "0.0"], [33, "0.0"], [14, "30.0"], [24, "40.0"], [34, "0.0"], [50, "53.13010235415598"], [100, "AcDbRotatedDimension"]],
    ezdxf: { type: 32, p10: [-8.0, 6.0], p11: [6.820000000000002, 26.135], p13: [0.0, 0.0], p14: [30.0, 40.0], p15: null, measurement: 50.0 },
  },
  {
    label: "angular",
    record: [[5, "A8"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D3"], [3, "EZ_CURVED"], [10, "107.0"], [20, "7.0"], [30, "0.0"], [11, "107.15909902576698"], [21, "7.159099025766972"], [31, "0.0"], [70, "37"], [71, "5"], [1, "<>"], [100, "AcDb3PointAngularDimension"], [13, "110.0"], [23, "0.0"], [33, "0.0"], [14, "100.0"], [24, "10.0"], [34, "0.0"], [15, "100.0"], [25, "0.0"], [35, "0.0"], [16, "0.0"], [26, "0.0"], [36, "0.0"]],
    ezdxf: { type: 37, p10: [107.0, 7.0], p11: [107.15909902576698, 7.159099025766972], p13: [110.0, 0.0], p14: [100.0, 10.0], p15: [100.0, 0.0], measurement: 90.0 },
  },
  {
    label: "angularReflex",
    record: [[5, "B8"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D4"], [3, "EZ_CURVED"], [10, "194.0"], [20, "-8.0"], [30, "0.0"], [11, "192.76983316236755"], [21, "-7.2301668376324475"], [31, "0.0"], [70, "37"], [71, "5"], [1, "<>"], [100, "AcDb3PointAngularDimension"], [13, "200.0"], [23, "10.0"], [33, "0.0"], [14, "210.0"], [24, "0.0"], [34, "0.0"], [15, "200.0"], [25, "0.0"], [35, "0.0"], [16, "0.0"], [26, "0.0"], [36, "0.0"]],
    ezdxf: { type: 37, p10: [194.0, -8.0], p11: [192.76983316236755, -7.2301668376324475], p13: [200.0, 10.0], p14: [210.0, 0.0], p15: [200.0, 0.0], measurement: 270.0 },
  },
  {
    label: "radius",
    record: [[5, "C8"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D5"], [3, "EZ_RADIUS"], [10, "60.0"], [20, "20.0"], [30, "0.0"], [11, "69.39212880653422"], [21, "25.6823557158515"], [31, "0.0"], [70, "36"], [71, "5"], [1, "<>"], [100, "AcDbRadialDimension"], [15, "68.66025403784438"], [25, "25.0"], [35, "0.0"]],
    ezdxf: { type: 36, p10: [60.0, 20.0], p11: [69.39212880653422, 25.6823557158515], p13: null, p14: null, p15: [68.66025403784438, 25.0], measurement: 9.999999999999996 },
  },
  {
    label: "radiusInside",
    record: [[5, "D2"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D6"], [3, "EZ_RADIUS"], [10, "0.0"], [20, "100.0"], [30, "0.0"], [11, "-2.0"], [21, "103.0"], [31, "0.0"], [70, "164"], [71, "5"], [1, "<>"], [100, "AcDbRadialDimension"], [15, "-5.547001962252292"], [25, "108.32050294337844"], [35, "0.0"]],
    ezdxf: { type: 164, p10: [0.0, 100.0], p11: [-2.0, 103.0], p13: null, p14: null, p15: [-5.547001962252292, 108.32050294337844], measurement: 10.000000000000005 },
  },
  {
    label: "diameter",
    record: [[5, "DC"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D7"], [3, "EZ_RADIUS"], [10, "90.60307379214092"], [20, "16.579798566743314"], [30, "0.0"], [11, "110.23617198087706"], [21, "23.965101912676044"], [31, "0.0"], [70, "35"], [71, "5"], [1, "<>"], [100, "AcDbDiametricDimension"], [15, "109.39692620785908"], [25, "23.420201433256686"], [35, "0.0"]],
    ezdxf: { type: 35, p10: [90.60307379214092, 16.579798566743314], p11: [110.23617198087706, 23.965101912676044], p13: null, p14: null, p15: [109.39692620785908, 23.420201433256686], measurement: 19.999999999999993 },
  },
  {
    label: "ordinateX",
    record: [[5, "E6"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D8"], [3, "EZDXF"], [10, "5.0"], [20, "3.0"], [30, "0.0"], [11, "19.77499999999999"], [21, "70.5"], [31, "0.0"], [70, "102"], [71, "5"], [1, "<>"], [100, "AcDbOrdinateDimension"], [13, "20.0"], [23, "60.0"], [33, "0.0"], [14, "19.999999999999993"], [24, "70.0"], [34, "0.0"]],
    ezdxf: { type: 102, p10: [5.0, 3.0], p11: [19.77499999999999, 70.5], p13: [20.0, 60.0], p14: [19.999999999999993, 70.0], p15: null, measurement: [15.0, 57.0] },
  },
  {
    label: "ordinateY",
    record: [[5, "F1"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D9"], [3, "EZDXF"], [10, "5.0"], [20, "3.0"], [30, "0.0"], [11, "30.500000000000004"], [21, "60.224999999999994"], [31, "0.0"], [70, "38"], [71, "5"], [1, "<>"], [100, "AcDbOrdinateDimension"], [13, "20.0"], [23, "60.0"], [33, "0.0"], [14, "30.000000000000004"], [24, "59.99999999999999"], [34, "0.0"]],
    ezdxf: { type: 38, p10: [5.0, 3.0], p11: [30.500000000000004, 60.224999999999994], p13: [20.0, 60.0], p14: [30.000000000000004, 59.99999999999999], p15: null, measurement: [15.0, 57.0] },
  },
];

/**
 * ⚠ With a HEADER naming AC1015. Without one ezdxf takes the file for R12 and
 * reads every DIMENSION here as type 0 measuring 0 — measured — so the
 * faithfulness check below would be comparing ezdxf with a different reading
 * of the same records.
 */
const fileOf = (records: [number, string][][]) =>
  [
    "0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1015", "0", "ENDSEC",
    "0", "SECTION", "2", "ENTITIES",
    ...records.flatMap((r) => ["0", "DIMENSION", ...r.flatMap(([c, v]) => [String(c), v])]),
    "0", "ENDSEC", "0", "EOF",
  ].join("\n");

const ids = () => {
  let n = 0;
  return () => `e${++n}`;
};
type Dim = Extract<Entity, { type: "dimension" }>;
const dimsOf = (text: string) => importDxf(text, ids()).entities.filter((e) => e.type === "dimension") as Dim[];

const P = (x: number, y: number): XY => ({ x, y });
const xy = (a: number[] | null | undefined) => (a ? P(a[0]!, a[1]!) : undefined);
const close = (a: XY | undefined, b: XY | undefined, digits = 9) => {
  expect(a, "missing point").toBeDefined();
  expect(b, "missing point").toBeDefined();
  expect(a!.x).toBeCloseTo(b!.x, digits);
  expect(a!.y).toBeCloseTo(b!.y, digits);
};
const dist = (a: XY, b: XY) => Math.hypot(b.x - a.x, b.y - a.y);
const DEG = 180 / Math.PI;

/** ezdxf's reading of every DIMENSION in a file, or null when ezdxf is absent. */
function ezdxfReadings(text: string): EzReading[] | null {
  const path = `${tmpdir()}/amdr-dxfdimkinds-${Date.now()}-${Math.random().toString(36).slice(2)}.dxf`;
  writeFileSync(path, text);
  try {
    const r = spawnSync(
      "python3",
      [
        "-c",
        `import ezdxf, json, sys
doc = ezdxf.readfile(sys.argv[1])
def p(e, k):
    return list(e.dxf.get(k))[:2] if e.dxf.hasattr(k) else None
out = []
for e in doc.modelspace().query("DIMENSION"):
    m = e.get_measurement()
    out.append({"type": e.dxf.dimtype, "p10": p(e, "defpoint"), "p11": p(e, "text_midpoint"),
        "p13": p(e, "defpoint2"), "p14": p(e, "defpoint3"), "p15": p(e, "defpoint4"),
        "measurement": [m.x, m.y] if hasattr(m, "x") else m})
print(json.dumps(out))`,
        path,
      ],
      { encoding: "utf8" },
    );
    if (r.status !== 0) return null;
    return JSON.parse(r.stdout) as EzReading[];
  } catch {
    return null;
  } finally {
    try {
      unlinkSync(path);
    } catch {
      /* the temp file is not the test */
    }
  }
}
const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

const fixtureText = fileOf(EZDXF_RECORDS.map((f) => f.record));
const read = dimsOf(fixtureText);
const fixture = (label: string) => EZDXF_RECORDS.find((f) => f.label === label)!.ezdxf;
const drafted = (label: string) => read[EZDXF_RECORDS.findIndex((f) => f.label === label)]!;

describe("⛔⛔ records ezdxf wrote, read by Draft, against ezdxf's own reading", () => {
  it("⚠ the lifted fixture reads in ezdxf exactly as ezdxf wrote it", () => {
    const again = ezdxfReadings(fixtureText);
    if (!again) {
      expect(EZDXF_PRESENT, "ezdxf is installed and could not read the fixture").toBe(false);
      return;
    }
    expect(again).toHaveLength(EZDXF_RECORDS.length);
    for (const [i, f] of EZDXF_RECORDS.entries()) {
      expect(again[i]!.type, f.label).toBe(f.ezdxf.type);
      for (const k of ["p10", "p11", "p13", "p14", "p15"] as const) expect(again[i]![k], `${f.label} ${k}`).toEqual(f.ezdxf[k]);
      expect(again[i]!.measurement, f.label).toEqual(f.ezdxf.measurement);
    }
  });

  it("every record imports as one dimension, and none is refused", () => {
    const r = importDxf(fixtureText, ids());
    expect(r.entities.filter((e) => e.type === "dimension")).toHaveLength(EZDXF_RECORDS.length);
    expect(r.unsupported.get("DIMENSION")).toBeUndefined();
    expect(r.skipped).toBe(0);
  });

  it("linear: ezdxf's vertical dimension measures 40 in Draft too", () => {
    const d = drafted("linear");
    expect([d.dimType, d.axis]).toEqual(["linear", "vertical"]);
    expect(d.measurement).toBeCloseTo(fixture("linear").measurement as number, 9);
  });

  it("⛔ aligned: ezdxf's aligned dimension comes in ALIGNED, measuring 50 — not vertical, measuring 40", () => {
    /**
     * ⚠⚠ **Pinned known-wrong until 0.6.7.** ezdxf writes an aligned dimension
     * as a ROTATED one (type 0) at the angle of its two points, 53.13° here,
     * and the reader snapped every rotated angle to the nearer axis, measuring
     * |Δy| = 40 where ezdxf, rightly, measures 50. A rotated dimension whose
     * angle IS its points' direction is an aligned dimension, and is read as
     * one now (`readRotatedDimension`). More angles, and the angles that are
     * neither, are in `dxfDimensionAngles.test.ts`.
     */
    const d = drafted("aligned");
    expect(fixture("aligned").measurement).toBeCloseTo(50, 9);
    expect([d.dimType, d.axis]).toEqual(["aligned", undefined]);
    expect(d.measurement).toBeCloseTo(fixture("aligned").measurement as number, 9);
    close(d.origin1, xy(fixture("aligned").p13));
    close(d.origin2, xy(fixture("aligned").p14));
  });

  it("⛔ angular: ezdxf's vertex, legs and arc point, and its angle", () => {
    for (const label of ["angular", "angularReflex"]) {
      const d = drafted(label);
      const ez = fixture(label);
      expect(d.dimType).toBe("angular");
      close(d.vertex, xy(ez.p15));
      close(d.origin1, xy(ez.p13));
      close(d.origin2, xy(ez.p14));
      close(d.linePoint, xy(ez.p10));
      expect(d.measurement * DEG, label).toBeCloseTo(ez.measurement as number, 9);
    }
  });

  it("⛔ radius: ezdxf's centre, its radius, and the arrowhead where ezdxf put it", () => {
    for (const label of ["radius", "radiusInside"]) {
      const d = drafted(label);
      const ez = fixture(label);
      expect(d.dimType).toBe("radial");
      close(d.vertex, xy(ez.p10));
      expect(d.measurement, label).toBeCloseTo(ez.measurement as number, 9);
      close(radialRayEnds(d)!.near, xy(ez.p15));
    }
    // ⚠ Outside or inside the curve as ezdxf's text is: one of each.
    expect(dist(drafted("radius").linePoint, drafted("radius").vertex!)).toBeGreaterThan(10);
    expect(dist(drafted("radiusInside").linePoint, drafted("radiusInside").vertex!)).toBeLessThan(10);
  });

  it("⚠ a radius whose text sits BEHIND its centre keeps its arrowhead at 15", () => {
    /**
     * HAND-BUILT, not ezdxf's: ezdxf turns the ray toward a text placed there
     * (measured — `location=(497,1)` about a centre at 500 moved its 15 to the
     * left). A file that does not would otherwise turn Draft's ray round and
     * draw the arrowhead on the far side of the circle.
     */
    const [d] = dimsOf(fileOf([[[8, "0"], [10, "0"], [20, "0"], [11, "-3"], [21, "1"], [70, "164"], [100, "AcDbRadialDimension"], [15, "10"], [25, "0"]]]));
    expect(d!.measurement).toBeCloseTo(10, 9);
    close(radialRayEnds(d!)!.near, P(10, 0));
  });

  it("⛔ diameter: the centre halfway between ezdxf's 10 and 15, and ezdxf's diameter", () => {
    const d = drafted("diameter");
    const ez = fixture("diameter");
    expect(d.dimType).toBe("diameter");
    const [p10, p15] = [xy(ez.p10)!, xy(ez.p15)!];
    close(d.vertex, P((p10.x + p15.x) / 2, (p10.y + p15.y) / 2));
    expect(d.measurement).toBeCloseTo(ez.measurement as number, 9);
    // The text's side is 15's — the ends come back where ezdxf put them.
    const ray = radialRayEnds(d)!;
    close(ray.near, p15);
    close(ray.far, p10);
  });

  it("⛔ ordinate: ezdxf's datum, feature and leader end, its X/Y type, and its distance", () => {
    for (const [label, axis] of [["ordinateX", "horizontal"], ["ordinateY", "vertical"]] as const) {
      const d = drafted(label);
      const ez = fixture(label);
      expect([d.dimType, d.axis]).toEqual(["ordinate", axis]);
      close(d.origin2, xy(ez.p10));
      close(d.origin1, xy(ez.p13));
      close(d.linePoint, xy(ez.p14));
      const v = ez.measurement as number[];
      expect(d.measurement, label).toBeCloseTo(axis === "horizontal" ? v[0]! : v[1]!, 9);
    }
  });
});

/** One sample per question a slot can answer wrong — the writer test's, and one slanted radius. */
const SAMPLES: { id: string; kind: DimType; o1: XY; o2: XY; at: XY; vertex?: XY; axis?: "horizontal" | "vertical" }[] = [
  { id: "linH", kind: "linear", o1: P(10, 20), o2: P(34, 60), at: P(5, 80), axis: "horizontal" },
  { id: "linV", kind: "linear", o1: P(10, 20), o2: P(34, 60), at: P(50, 5), axis: "vertical" },
  { id: "ali", kind: "aligned", o1: P(0, 0), o2: P(30, 40), at: P(-8, 6) },
  { id: "angCcw", kind: "angular", o1: P(110, 0), o2: P(100, 10), at: P(107, 7), vertex: P(100, 0) },
  { id: "angCw", kind: "angular", o1: P(160, 10), o2: P(170, 0), at: P(167, 7), vertex: P(160, 0) },
  { id: "angReflex", kind: "angular", o1: P(210, 0), o2: P(200, 10), at: P(194, -8), vertex: P(200, 0) },
  { id: "rad", kind: "radial", o1: P(70, 20), o2: P(70, 20), at: P(60, 35), vertex: P(60, 20) },
  { id: "radIn", kind: "radial", o1: P(10, 100), o2: P(10, 100), at: P(3, 104), vertex: P(0, 100) },
  { id: "radSlant", kind: "radial", o1: P(410, 0), o2: P(410, 0), at: P(420, 10), vertex: P(400, 0) },
  { id: "dia", kind: "diameter", o1: P(110, 20), o2: P(110, 20), at: P(75, 20), vertex: P(100, 20) },
  { id: "diaUp", kind: "diameter", o1: P(310, 20), o2: P(310, 20), at: P(300, 24), vertex: P(300, 20) },
  { id: "ordX", kind: "ordinate", o1: P(20, 60), o2: P(0, 0), at: P(20, 70), axis: "horizontal" },
  { id: "ordY", kind: "ordinate", o1: P(20, 60), o2: P(5, 3), at: P(30, 60), axis: "vertical" },
];

const drawing = createDrawing();
for (const s of SAMPLES) {
  const fields = makeDimensionFields(s.kind, s.o1, s.o2, s.at, {
    ...(s.vertex ? { vertex: s.vertex } : {}),
    ...(s.axis ? { axis: s.axis } : {}),
  });
  drawing.add({ id: s.id, layerId: "0", ...DEFAULT_APPEARANCE, ...fields, measurement: measureDimension(fields) } as Entity);
}
const original = (id: string) => [...drawing.modelSpace().all()].find((e) => e.id === id)! as Dim;
const back = dimsOf(exportDxf(drawing, "R2000").text);
const returned = (id: string) => back[SAMPLES.findIndex((s) => s.id === id)]!;
const pictureOf = (d: Dim) =>
  dimensionPicture(d, { dimStyle: (sid) => drawing.dimStyle(sid), formatMeasurement: drawing.formatMeasurement })!.geometry;

describe("⛔⛔ Draft's own round trip: every kind comes back measuring and drawing what it did", () => {
  it("every sample comes back, as its own kind", () => {
    expect(back.map((d) => d.dimType)).toEqual(SAMPLES.map((s) => s.kind));
  });

  it("⛔ every measurement is the one it went out with", () => {
    for (const s of SAMPLES) expect(returned(s.id).measurement, s.id).toBeCloseTo(original(s.id).measurement, 9);
  });

  it("⛔ linear and aligned: the origins, the axis, and the dimension LINE where it was", () => {
    for (const id of ["linH", "linV", "ali"]) {
      const [a, b] = [original(id), returned(id)];
      close(b.origin1, a.origin1);
      close(b.origin2, a.origin2);
      expect(b.axis, id).toBe(a.axis);
      // ⚠ linePoint is any point on the line; the PICTURE is what must not move.
      const [pa, pb] = [pictureOf(a), pictureOf(b)];
      close(pb.dimLine[0]![0], pa.dimLine[0]![0]);
      close(pb.dimLine[0]![1], pa.dimLine[0]![1]);
    }
  });

  it("⛔ angular: the vertex, the arc point and the sweep — legs exchanged when picked clockwise", () => {
    for (const id of ["angCcw", "angCw", "angReflex"]) {
      const [a, b] = [original(id), returned(id)];
      close(b.vertex, a.vertex);
      close(b.linePoint, a.linePoint);
      const [arcA, arcB] = [pictureOf(a).dimArcs[0]!, pictureOf(b).dimArcs[0]!];
      expect(arcB.radius, id).toBeCloseTo(arcA.radius, 9);
      expect(new Set([b.origin1, b.origin2].map((p) => `${p.x},${p.y}`))).toEqual(
        new Set([a.origin1, a.origin2].map((p) => `${p.x},${p.y}`)),
      );
    }
    // The clockwise pick is the one whose legs come back exchanged.
    close(returned("angCw").origin1, original("angCw").origin2);
  });

  it("⛔ radius and diameter: the centre, the radius, the arrowheads, and which side of the curve", () => {
    for (const id of ["rad", "radIn", "radSlant", "dia", "diaUp"]) {
      const [a, b] = [original(id), returned(id)];
      close(b.vertex, a.vertex);
      const [pa, pb] = [pictureOf(a), pictureOf(b)];
      expect(pb.arrows.length, id).toBe(pa.arrows.length);
      for (const [i, arrow] of pa.arrows.entries()) close(pb.arrows[i]!.at, arrow.at);
      expect(pb.textOutside, id).toBe(pa.textOutside);
    }
  });

  it("⚠ an OUTSIDE radius's leader end comes back within one text gap of where it was", () => {
    /**
     * The one placement DXF has no group for: Draft sets the text a gap ABOVE
     * the leader's end, and reads the end back from the text along the ray. On
     * a horizontal ray that is exact; otherwise it is off by the gap times the
     * ray's sine — the whole gap on a vertical one. Measured, not assumed: the
     * three below are exact, a full gap, and part of one.
     */
    const gap = drawing.dimStyle(original("radSlant").styleId).textGap;
    const off = (id: string) => dist(returned(id).linePoint, original(id).linePoint);
    expect(off("dia")).toBeLessThan(1e-9);
    expect(off("rad")).toBeCloseTo(gap, 9);
    expect(off("radSlant")).toBeGreaterThan(0);
    expect(off("radSlant")).toBeLessThan(gap);
  });

  it("⛔ ordinate: the datum, the feature, the leader end and the axis, exactly", () => {
    for (const id of ["ordX", "ordY"]) {
      const [a, b] = [original(id), returned(id)];
      close(b.origin1, a.origin1);
      close(b.origin2, a.origin2);
      close(b.linePoint, a.linePoint);
      expect(b.axis, id).toBe(a.axis);
    }
  });
});

describe("⚠⚠ Draft's own exports up to 0.6.5, which put these points in other groups", () => {
  /**
   * Lifted verbatim from a 0.6.5-writer export of `dia` and `ordX` above —
   * before the slots were fixed. Its diameter has the CENTRE in 10 and a 42
   * twice the 10–15 distance; its ordinate has the datum in 10 AND 13.
   */
  const LEGACY_DIAMETER: [number, string][] = [[5, "16A"], [330, "1F"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D9"], [10, "100"], [20, "20"], [30, "0"], [11, "75"], [21, "20.6"], [31, "0"], [70, "163"], [71, "5"], [42, "20"], [3, "Standard"], [100, "AcDbDiametricDimension"], [15, "110"], [25, "20"], [35, "0"]];
  const LEGACY_ORDINATE: [number, string][] = [[5, "16C"], [330, "1F"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D11"], [10, "0"], [20, "0"], [30, "0"], [11, "20.6"], [21, "70"], [31, "0"], [70, "166"], [71, "5"], [42, "20"], [3, "Standard"], [100, "AcDbOrdinateDimension"], [13, "0"], [23, "0"], [33, "0"], [14, "20"], [24, "60"], [34, "0"]];

  it("⛔ an old diameter is recognised by its 42 and comes back its own size, placed where it was", () => {
    const [d] = dimsOf(fileOf([LEGACY_DIAMETER]));
    expect(d!.dimType).toBe("diameter");
    close(d!.vertex, P(100, 20));
    expect(d!.measurement).toBeCloseTo(20, 9);
    close(d!.linePoint, P(75, 20));
  });

  it("⛔ an old ordinate is REFUSED and counted, as every ordinate was — not read as measuring nothing", () => {
    const r = importDxf(fileOf([LEGACY_ORDINATE]), ids());
    expect(r.entities.filter((e) => e.type === "dimension")).toEqual([]);
    expect(r.unsupported.get("DIMENSION")).toBe(1);
  });
});
