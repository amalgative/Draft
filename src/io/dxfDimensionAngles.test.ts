import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see pluralRule.test.ts
import { writeFileSync, unlinkSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { importDxf } from "./dxfImport";
import { dwgDimensionEntity } from "./dwgImport";
import type { DwgDimension } from "./convert/dwg";
import { readRotatedDimension, readTwoLineAngular } from "./dimensionDefinition";
import { EZDXF_ANGULAR_RECORDS } from "./__fixtures__/ezdxfAngularDimensions";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing } from "../engine/scene/drawing";
import type { Entity } from "../engine/scene/entity";
import { dimensionPicture } from "../engine/export/dimensionPicture";
import { measureDimension } from "../engine/dimension/geometry";

/**
 * ⛔⛔ **A DIMENSION's ANGLE, into Draft: the aligned dimension that came in as
 * a vertical one, and the two-line angular that did not come in at all.**
 *
 * ⚠⚠ Until 0.6.7 a ROTATED dimension (type 0) at any angle was snapped to the
 * nearer axis, so ezdxf's aligned dimension — which it writes as type 0 at its
 * points' own angle — came in VERTICAL, measuring 40 where the file measured
 * 50. And the TWO-LINE angular (type 2) was refused and counted. Both readers
 * now go through `dimensionDefinition.ts`.
 *
 * ⚠ The records below were written by **ezdxf 1.4.4's own builders**
 * (`add_aligned_dim`, `add_linear_dim`, `add_angular_dim_2l`,
 * `add_angular_dim_3p`), lifted VERBATIM, with ezdxf's own reading of each
 * beside them — its `get_measurement()`, and for an angular one the centre and
 * radius of the arc its renderer drew. Draft is compared with ezdxf, never with
 * Draft. The first test proves the lifting faithful when ezdxf is installed.
 *
 * ⚠⚠ **Where ezdxf is not the oracle, and why.** ezdxf measures a two-line
 * angular from the first line's DIRECTION to the second's, counter-clockwise,
 * and ignores the arc point (`measure_angle_between_two_lines`; its builder's
 * docstring says it "does not always match the result in CAD applications").
 * Its renderer draws the arc in that quadrant too, wherever group 16 is. So
 * for an arc point in another quadrant the GEOMETRY is the oracle: the
 * quadrant 16 lies in, measured from the lines' intersection — which is
 * ezdxf's arc centre, and is still compared with it.
 */

type XY = { x: number; y: number };
type EzReading = {
  type: number;
  p10: number[] | null;
  p13: number[] | null;
  p14: number[] | null;
  p15: number[] | null;
  p16: number[] | null;
  angle: number | null;
  text: string | null;
  measurement: number;
  /** The centre and radius of the arc ezdxf's renderer drew, for an angular one. */
  arc: number[] | null;
};

/**
 * Generated 2026-10-18 by ezdxf 1.4.4 (`ezdxf.new("R2000", setup=True)`), each
 * rendered, saved and its record copied as written:
 * - `add_aligned_dim(p1=(10,10), p2=(10,10)+50·(cos a, sin a), distance=8)` for
 *   a = 0, 30, 90, 135, 200, 300; and `p1=(0,0) p2=(30,40) distance=10
 *   text="<> TYP"`;
 * - `add_linear_dim(base=(0,70) p1=(10,20) p2=(34,60) angle=0)`, the same at
 *   `base=(50,5) angle=270`, `base=(0,40) p1=(0,0) p2=(40,10) angle=30`, and
 *   `base=(-20,20) p1=(0,0) p2=(30,40) angle=120 text="EXACT"`;
 * - `add_angular_dim_2l` with `line1=((100,0),(120,0)) line2=((100,0),(110,10))`
 *   and `base` (108,4), (92,-4) and (97,6); the lines reversed with
 *   `base=(108,4) text="<> DEG"`; and lines that do not reach their vertex,
 *   `line1=((5,0),(30,0)) line2=((2.5,4.33…),(10,17.32…)) base=(18,12)`;
 * - `add_angular_dim_3p(base=(305,8) center=(300,0) p1=(310,0) p2=(295,8.66…))`
 *   and `(base=(406,3) center=(400,0) p1=(410,0) p2=(407.07…,7.07…) text="CHECK")`.
 */
const EZDXF_RECORDS: { label: string; record: [number, string][]; ezdxf: EzReading }[] = [
  {
    label: "aligned0",
    record: [[5, "8A"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D1"], [3, "EZDXF"], [10, "10.0"], [20, "18.0"], [30, "0.0"], [11, "35.0"], [21, "18.225"], [31, "0.0"], [70, "32"], [71, "5"], [1, "<>"], [100, "AcDbAlignedDimension"], [13, "10.0"], [23, "10.0"], [33, "0.0"], [14, "60.0"], [24, "10.0"], [34, "0.0"], [50, "0.0"], [100, "AcDbRotatedDimension"]],
    ezdxf: { type: 32, p10: [10.0, 18.0], p13: [10.0, 10.0], p14: [60.0, 10.0], p15: null, p16: null, angle: 0.0, text: "<>", measurement: 50.0, arc: null },
  },
  {
    label: "aligned30",
    record: [[5, "99"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D2"], [3, "EZDXF"], [10, "6.000000000000003"], [20, "16.928203230275507"], [30, "0.0"], [11, "27.538135094610972"], [21, "29.623058946127003"], [31, "0.0"], [70, "32"], [71, "5"], [1, "<>"], [100, "AcDbAlignedDimension"], [13, "10.0"], [23, "10.0"], [33, "0.0"], [14, "53.30127018922194"], [24, "35.0"], [34, "0.0"], [50, "29.999999999999996"], [100, "AcDbRotatedDimension"]],
    ezdxf: { type: 32, p10: [6.000000000000003, 16.928203230275507], p13: [10.0, 10.0], p14: [53.30127018922194, 35.0], p15: null, p16: null, angle: 29.999999999999996, text: "<>", measurement: 50.000000000000014, arc: null },
  },
  {
    label: "aligned90",
    record: [[5, "A8"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D3"], [3, "EZDXF"], [10, "2.0"], [20, "10.0"], [30, "0.0"], [11, "1.775"], [21, "35.0"], [31, "0.0"], [70, "32"], [71, "5"], [1, "<>"], [100, "AcDbAlignedDimension"], [13, "10.0"], [23, "10.0"], [33, "0.0"], [14, "10.000000000000004"], [24, "60.0"], [34, "0.0"], [50, "90.0"], [100, "AcDbRotatedDimension"]],
    ezdxf: { type: 32, p10: [2.0, 10.0], p13: [10.0, 10.0], p14: [10.000000000000004, 60.0], p15: null, p16: null, angle: 90.0, text: "<>", measurement: 50.0, arc: null },
  },
  {
    label: "aligned135",
    record: [[5, "B7"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D4"], [3, "EZDXF"], [10, "4.343145750507618"], [20, "4.34314575050762"], [30, "0.0"], [11, "-13.493622804923042"], [21, "21.861716254404335"], [31, "0.0"], [70, "32"], [71, "5"], [1, "<>"], [100, "AcDbAlignedDimension"], [13, "10.0"], [23, "10.0"], [33, "0.0"], [14, "-25.35533905932737"], [24, "45.35533905932738"], [34, "0.0"], [50, "135.0"], [100, "AcDbRotatedDimension"]],
    ezdxf: { type: 32, p10: [4.343145750507618, 4.34314575050762], p13: [10.0, 10.0], p14: [-25.35533905932737, 45.35533905932738], p15: null, p16: null, angle: 135.0, text: "<>", measurement: 49.99999999999999, arc: null },
  },
  {
    label: "aligned200",
    record: [[5, "C6"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D5"], [3, "EZDXF"], [10, "12.736161146605346"], [20, "2.4824590337127317"], [30, "0.0"], [11, "-10.679199840794094"], [21, "-6.279475389105811"], [31, "0.0"], [70, "32"], [71, "5"], [1, "<>"], [100, "AcDbAlignedDimension"], [13, "10.0"], [23, "10.0"], [33, "0.0"], [14, "-36.98463103929542"], [24, "-7.101007166283434"], [34, "0.0"], [50, "-160.00000000000003"], [100, "AcDbRotatedDimension"]],
    ezdxf: { type: 32, p10: [12.736161146605346, 2.4824590337127317], p13: [10.0, 10.0], p14: [-36.98463103929542, -7.101007166283434], p15: null, p16: null, angle: -160.00000000000003, text: "<>", measurement: 50.0, arc: null },
  },
  {
    label: "aligned300",
    record: [[5, "D5"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D6"], [3, "EZDXF"], [10, "16.928203230275507"], [20, "14.000000000000004"], [30, "0.0"], [11, "29.62305894612701"], [21, "-7.538135094610959"], [31, "0.0"], [70, "32"], [71, "5"], [1, "<>"], [100, "AcDbAlignedDimension"], [13, "10.0"], [23, "10.0"], [33, "0.0"], [14, "35.00000000000001"], [24, "-33.30127018922193"], [34, "0.0"], [50, "-59.99999999999999"], [100, "AcDbRotatedDimension"]],
    ezdxf: { type: 32, p10: [16.928203230275507, 14.000000000000004], p13: [10.0, 10.0], p14: [35.00000000000001, -33.30127018922193], p15: null, p16: null, angle: -59.99999999999999, text: "<>", measurement: 50.00000000000001, arc: null },
  },
  {
    label: "alignedText",
    record: [[5, "E4"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D7"], [3, "EZDXF"], [10, "-8.0"], [20, "6.0"], [30, "0.0"], [11, "6.820000000000002"], [21, "26.135"], [31, "0.0"], [70, "32"], [71, "5"], [1, "<> TYP"], [100, "AcDbAlignedDimension"], [13, "0.0"], [23, "0.0"], [33, "0.0"], [14, "30.0"], [24, "40.0"], [34, "0.0"], [50, "53.13010235415598"], [100, "AcDbRotatedDimension"]],
    ezdxf: { type: 32, p10: [-8.0, 6.0], p13: [0.0, 0.0], p14: [30.0, 40.0], p15: null, p16: null, angle: 53.13010235415598, text: "<> TYP", measurement: 50.0, arc: null },
  },
  {
    label: "rotated0",
    record: [[5, "F3"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D8"], [3, "EZDXF"], [10, "10.0"], [20, "70.0"], [30, "0.0"], [11, "22.0"], [21, "70.225"], [31, "0.0"], [70, "32"], [71, "5"], [1, "<>"], [100, "AcDbAlignedDimension"], [13, "10.0"], [23, "20.0"], [33, "0.0"], [14, "34.0"], [24, "60.0"], [34, "0.0"], [50, "0.0"], [100, "AcDbRotatedDimension"]],
    ezdxf: { type: 32, p10: [10.0, 70.0], p13: [10.0, 20.0], p14: [34.0, 60.0], p15: null, p16: null, angle: 0.0, text: "<>", measurement: 24.0, arc: null },
  },
  {
    label: "rotated270",
    record: [[5, "102"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D9"], [3, "EZDXF"], [10, "50.0"], [20, "20.0"], [30, "0.0"], [11, "49.775"], [21, "40.0"], [31, "0.0"], [70, "32"], [71, "5"], [1, "<>"], [100, "AcDbAlignedDimension"], [13, "10.0"], [23, "20.0"], [33, "0.0"], [14, "34.0"], [24, "60.0"], [34, "0.0"], [50, "270.0"], [100, "AcDbRotatedDimension"]],
    ezdxf: { type: 32, p10: [50.0, 20.0], p13: [10.0, 20.0], p14: [34.0, 60.0], p15: null, p16: null, angle: 270.0, text: "<>", measurement: 40.0, arc: null },
  },
  {
    label: "rotated30",
    record: [[5, "111"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D10"], [3, "EZDXF"], [10, "-17.320508075688767"], [20, "30.000000000000007"], [30, "0.0"], [11, "-0.26794456622766843"], [21, "40.10510975369589"], [31, "0.0"], [70, "32"], [71, "5"], [1, "<>"], [100, "AcDbAlignedDimension"], [13, "0.0"], [23, "0.0"], [33, "0.0"], [14, "40.0"], [24, "10.0"], [34, "0.0"], [50, "30.0"], [100, "AcDbRotatedDimension"]],
    ezdxf: { type: 32, p10: [-17.320508075688767, 30.000000000000007], p13: [0.0, 0.0], p14: [40.0, 10.0], p15: null, p16: null, angle: 30.0, text: "<>", measurement: 39.64101615137755, arc: null },
  },
  {
    label: "rotated120Text",
    record: [[5, "120"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D11"], [3, "EZDXF"], [10, "-6.339745962155619"], [20, "-3.660254037844389"], [30, "0.0"], [11, "-11.444855715851503"], [21, "4.732055433772319"], [31, "0.0"], [70, "32"], [71, "5"], [1, "EXACT"], [100, "AcDbAlignedDimension"], [13, "0.0"], [23, "0.0"], [33, "0.0"], [14, "30.0"], [24, "40.0"], [34, "0.0"], [50, "120.0"], [100, "AcDbRotatedDimension"]],
    ezdxf: { type: 32, p10: [-6.339745962155619, -3.660254037844389], p13: [0.0, 0.0], p14: [30.0, 40.0], p15: null, p16: null, angle: 120.0, text: "EXACT", measurement: 19.641016151377556, arc: null },
  },
  // ⚠ The two-line and three-point angulars live where the DWG test reads them too.
  ...EZDXF_ANGULAR_RECORDS.map(({ name, ...rest }) => ({ label: name, ...rest })),
];

/** With a HEADER naming AC1015 — without one ezdxf reads every DIMENSION as R12. */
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
const close = (a: XY | undefined, b: XY | undefined, digits = 9, what = "") => {
  expect(a, `missing point ${what}`).toBeDefined();
  expect(b, `missing point ${what}`).toBeDefined();
  expect(a!.x, what).toBeCloseTo(b!.x, digits);
  expect(a!.y, what).toBeCloseTo(b!.y, digits);
};
const sub = (a: XY, b: XY): XY => P(a.x - b.x, a.y - b.y);
const cross = (a: XY, b: XY) => a.x * b.y - a.y * b.x;
const dot = (a: XY, b: XY) => a.x * b.x + a.y * b.y;
const len = (a: XY) => Math.hypot(a.x, a.y);
const DEG = 180 / Math.PI;
/** The unit-free sine of the angle between two directions. */
const sine = (a: XY, b: XY) => cross(a, b) / (len(a) * len(b));

/** ezdxf's reading of every DIMENSION in a file, or null when ezdxf is absent. */
function ezdxfReadings(text: string): EzReading[] | null {
  const path = `${tmpdir()}/amdr-dxfdimangles-${Date.now()}-${Math.random().toString(36).slice(2)}.dxf`;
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
    blk = doc.blocks.get(e.dxf.geometry) if e.dxf.hasattr("geometry") else None
    arcs = [[a.dxf.center.x, a.dxf.center.y, a.dxf.radius] for a in blk if a.dxftype() == "ARC"] if blk else []
    out.append({"type": e.dxf.dimtype, "p10": p(e, "defpoint"), "p13": p(e, "defpoint2"),
        "p14": p(e, "defpoint3"), "p15": p(e, "defpoint4"), "p16": p(e, "defpoint5"),
        "angle": e.dxf.get("angle", None), "text": e.dxf.get("text", None),
        "measurement": e.get_measurement(), "arc": arcs[0] if arcs else None,
        "actual": e.dxf.get("actual_measurement", None)})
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
const result = importDxf(fixtureText, ids());
const read = result.entities.filter((e) => e.type === "dimension") as Dim[];
const fixture = (label: string) => EZDXF_RECORDS.find((f) => f.label === label)!.ezdxf;
const drafted = (label: string) => read[EZDXF_RECORDS.findIndex((f) => f.label === label)]!;
const pictureOf = (d: Dim, drawing = createDrawing()) =>
  dimensionPicture(d, { dimStyle: (sid) => drawing.dimStyle(sid), formatMeasurement: drawing.formatMeasurement })!.geometry;

const ALIGNED = ["aligned30", "aligned135", "aligned200", "aligned300", "alignedText"];
const TWO_LINE_AGREED = ["twoLine45", "twoLineVirtual60", "twoLineReversedText"];

describe("⛔⛔ records ezdxf wrote, read by Draft, against ezdxf's own reading", () => {
  it("⚠ the lifted fixture reads in ezdxf exactly as ezdxf wrote it", () => {
    const again = ezdxfReadings(fixtureText);
    if (!again) {
      expect(EZDXF_PRESENT, "ezdxf is installed and could not read the fixture").toBe(false);
      return;
    }
    expect(again).toHaveLength(EZDXF_RECORDS.length);
    for (const [i, f] of EZDXF_RECORDS.entries()) {
      for (const k of ["type", "p10", "p13", "p14", "p15", "p16", "angle", "text"] as const)
        expect(again[i]![k], `${f.label} ${k}`).toEqual(f.ezdxf[k]);
      expect(again[i]!.measurement, `${f.label} measurement`).toBeCloseTo(f.ezdxf.measurement, 11);
    }
  });

  it("every record imports as one dimension: none refused, none skipped", () => {
    expect(read).toHaveLength(EZDXF_RECORDS.length);
    expect(result.unsupported.get("DIMENSION")).toBeUndefined();
    expect(result.skipped).toBe(0);
  });

  it("⛔ ezdxf's aligned dimensions, at five angles, come in ALIGNED and measure what ezdxf measures", () => {
    for (const label of ALIGNED) {
      const d = drafted(label);
      const ez = fixture(label);
      expect([d.dimType, d.axis], label).toEqual(["aligned", undefined]);
      close(d.origin1, xy(ez.p13), 9, label);
      close(d.origin2, xy(ez.p14), 9, label);
      close(d.linePoint, xy(ez.p10), 9, label);
      expect(d.measurement, label).toBeCloseTo(ez.measurement, 9);
      expect(measureDimension(d), label).toBeCloseTo(ez.measurement, 9);
    }
  });

  it("⚠ at 0° and 90° an aligned dimension IS a horizontal or vertical one — the same record, the same number", () => {
    // ezdxf's aligned dimension along an axis is a type 0 at 0° or 90°, which
    // is exactly a rotated one; Draft reads it as its linear, exactly.
    for (const [label, axis] of [["aligned0", "horizontal"], ["aligned90", "vertical"]] as const) {
      const d = drafted(label);
      expect([d.dimType, d.axis], label).toEqual(["linear", axis]);
      expect(d.measurement, label).toBeCloseTo(fixture(label).measurement, 9);
    }
  });

  it("rotated on an axis, with points off it: horizontal or vertical, measuring along the axis", () => {
    for (const [label, axis] of [["rotated0", "horizontal"], ["rotated270", "vertical"]] as const) {
      const d = drafted(label);
      expect([d.dimType, d.axis], label).toEqual(["linear", axis]);
      expect(d.measurement, label).toBeCloseTo(fixture(label).measurement, 9);
      close(d.origin1, xy(fixture(label).p13), 9, label);
      close(d.origin2, xy(fixture(label).p14), 9, label);
    }
  });

  it("⛔ rotated at an angle Draft cannot hold: the nearest aligned form, ezdxf's number, and COUNTED", () => {
    for (const label of ["rotated30", "rotated120Text"]) {
      const d = drafted(label);
      const ez = fixture(label);
      const u = P(Math.cos(ez.angle! / DEG), Math.sin(ez.angle! / DEG));
      expect(d.dimType, label).toBe("aligned");
      expect(d.measurement, label).toBeCloseTo(ez.measurement, 9);
      // The first origin is the file's; the second is on the file's second
      // extension line, which runs across the dimension line's direction.
      close(d.origin1, xy(ez.p13), 9, label);
      expect(dot(sub(d.origin2, xy(ez.p14)!), u), `${label}: origin2 left its extension line`).toBeCloseTo(0, 9);
      // ⚠ The dimension LINE runs along the file's angle, through its 10.
      const [a, b] = pictureOf(d).dimLine[0]!;
      expect(Math.abs(sine(sub(b, a), u)), `${label}: the line is not at ${ez.angle}°`).toBeLessThan(1e-12);
      expect(Math.abs(sine(sub(xy(ez.p10)!, a), u)), `${label}: the line left 10`).toBeLessThan(1e-12);
    }
    expect(result.dimensionsApproximated).toBe(2);
  });

  it("⚠ a type 1 ALIGNED record — no angle — measures its points' distance", () => {
    /**
     * HAND-EDITED from ezdxf's `aligned30`: 70 set to 33 and the rotated
     * subclass (50 and its marker) removed, which is how an aligned record
     * reads when its writer keeps the kinds apart. ⚠ ezdxf is not the oracle
     * here: its `measure_linear_distance` projects onto 50, which this record
     * does not have — the geometry is.
     */
    const rec = EZDXF_RECORDS.find((f) => f.label === "aligned30")!.record
      .filter(([c, v]) => c !== 50 && v !== "AcDbRotatedDimension")
      .map(([c, v]): [number, string] => (c === 70 ? [70, "33"] : [c, v]));
    const [d] = dimsOf(fileOf([rec]));
    expect([d!.dimType, d!.axis]).toEqual(["aligned", undefined]);
    expect(d!.measurement).toBeCloseTo(50, 9);
  });

  it("⛔ two-line angular, where ezdxf's rule and the arc point agree: ezdxf's vertex, angle and arc", () => {
    for (const label of TWO_LINE_AGREED) {
      const d = drafted(label);
      const ez = fixture(label);
      expect(d.dimType, label).toBe("angular");
      close(d.vertex, P(ez.arc![0]!, ez.arc![1]!), 9, `${label} vertex`);
      close(d.linePoint, xy(ez.p16), 9, `${label} arc point`);
      expect(d.measurement * DEG, label).toBeCloseTo(ez.measurement, 9);
      const arc = pictureOf(d).dimArcs[0]!;
      close(arc.center, P(ez.arc![0]!, ez.arc![1]!), 9, `${label} arc centre`);
      expect(arc.radius, label).toBeCloseTo(ez.arc![2]!, 9);
    }
  });

  it("⛔ each leg is on its OWN line — the first on 13→14, the second on 15→10", () => {
    for (const label of [...TWO_LINE_AGREED, "twoLineOpposite", "twoLineAdjacent"]) {
      const d = drafted(label);
      const ez = fixture(label);
      const [a1, a2, b1, b2] = [xy(ez.p13)!, xy(ez.p14)!, xy(ez.p15)!, xy(ez.p10)!];
      // ⚠ The distance from the line, as a fraction of the line's own length.
      const off = (o: XY, p: XY, q: XY) => Math.abs(cross(sub(o, p), sub(q, p))) / dot(sub(q, p), sub(q, p));
      expect(off(d.origin1, a1, a2), `${label}: origin1 is off line 1`).toBeLessThan(1e-12);
      expect(off(d.origin2, b1, b2), `${label}: origin2 is off line 2`).toBeLessThan(1e-12);
    }
  });

  it("⛔ two-line angular in ANOTHER quadrant: the angle 16 is in, where ezdxf reads the first quadrant's", () => {
    /**
     * Lines y = 0 and y = x − 100, crossing at (100, 0). The arc point (92, −4)
     * is in the quadrant OPPOSITE the first, bounded by the rays 180° and
     * 225°: 45°. (97, 6) is in the NEXT one, between 45° and 180°: 135°.
     * ezdxf reads 45° for both, and draws both arcs between 0° and 45°.
     */
    for (const [label, truth, rays] of [["twoLineOpposite", 45, [180, 225]], ["twoLineAdjacent", 135, [45, 180]]] as const) {
      const d = drafted(label);
      const ez = fixture(label);
      close(d.vertex, P(ez.arc![0]!, ez.arc![1]!), 9, `${label} vertex`);
      expect(d.measurement * DEG, label).toBeCloseTo(truth, 9);
      const legs = [d.origin1, d.origin2].map((o) => ((Math.atan2(o.y - d.vertex!.y, o.x - d.vertex!.x) * DEG) + 360) % 360);
      expect(legs.map((a) => Math.round(a * 1e9) / 1e9).sort((a, b) => a - b), label).toEqual([...rays]);
      close(d.linePoint, xy(ez.p16), 9, `${label} arc point`);
    }
    // ⚠ ezdxf's own divergence, pinned so the reason above stays true.
    expect(fixture("twoLineAdjacent").measurement).toBeCloseTo(45, 9);
  });

  it("three-point angular: ezdxf's vertex and angle", () => {
    for (const label of ["threePoint120", "threePoint45Text"]) {
      const d = drafted(label);
      const ez = fixture(label);
      expect(d.dimType, label).toBe("angular");
      close(d.vertex, xy(ez.p15), 9, label);
      expect(d.measurement * DEG, label).toBeCloseTo(ez.measurement, 9);
    }
  });

  it("text overrides come through on every kind; `<>` alone is no override", () => {
    const expected: Record<string, string | undefined> = {
      alignedText: "<> TYP",
      rotated120Text: "EXACT",
      twoLineReversedText: "<> DEG",
      threePoint45Text: "CHECK",
      aligned30: undefined,
      twoLine45: undefined,
    };
    for (const [label, text] of Object.entries(expected)) {
      expect(fixture(label).text ?? "<>", label).toBe(text ?? "<>");
      expect(drafted(label).textOverride, label).toBe(text);
    }
  });
});

describe("⛔⛔ the round trip: imported, exported by Draft, read again by Draft and by ezdxf", () => {
  const drawing = createDrawing();
  for (const d of read) drawing.add(d);
  const text = exportDxf(drawing, "R2000").text;
  const back = dimsOf(text);
  /** Draft's DXF type for each kind it holds. */
  const TYPE: Record<string, number> = { linear: 0, aligned: 1, angular: 5 };

  it("Draft reads back every kind and every measurement it wrote", () => {
    expect(back.map((d) => d.dimType)).toEqual(read.map((d) => d.dimType));
    for (const [i, d] of read.entries()) {
      expect(back[i]!.measurement, EZDXF_RECORDS[i]!.label).toBeCloseTo(d.measurement, 9);
      expect(back[i]!.axis, EZDXF_RECORDS[i]!.label).toBe(d.axis);
      expect(back[i]!.textOverride, EZDXF_RECORDS[i]!.label).toBe(d.textOverride);
    }
  });

  it("⛔ ezdxf reads Draft's export as the same kinds, with the same measurements", () => {
    const ez = ezdxfReadings(text);
    if (!ez) {
      expect(EZDXF_PRESENT, "ezdxf is installed and could not read Draft's DXF").toBe(false);
      return;
    }
    expect(ez).toHaveLength(read.length);
    for (const [i, d] of read.entries()) {
      const label = EZDXF_RECORDS[i]!.label;
      const e = ez[i]!;
      expect(e.type & 7, label).toBe(TYPE[d.dimType]);
      // ⚠ An aligned record carries no 50, and ezdxf's measurement projects onto
      // 50 (`dxfDimensionPoints.test.ts` says the same); its two points are
      // what it holds, so their distance is ezdxf's aligned answer.
      const ezMeasured =
        d.dimType === "aligned" ? len(sub(xy(e.p14)!, xy(e.p13)!)) : d.dimType === "angular" ? e.measurement / DEG : e.measurement;
      expect(ezMeasured, label).toBeCloseTo(d.measurement, 9);
      expect((e as EzReading & { actual: number | null }).actual, label).toBeCloseTo(d.measurement, 9);
    }
  });
});

describe("⛔ the DWG reader asks the same question through the same function", () => {
  /**
   * `dwgDimensionEntity` snapped a LINEAR record's rotation to the nearer axis
   * with its own copy of the DXF reader's `|sin θ| > 0.5`. The DWG record
   * carries its measurement, so the number survived — on a picture measuring
   * something else, which the first edit recomputed to the wrong value.
   */
  const dwg = (first: XY, second: XY, rotation: number, measurement: number) =>
    ({
      first: [first.x, first.y, 0],
      second: [second.x, second.y, 0],
      definition: [-8, 6, 0],
      rotation,
      measurement,
      userText: "",
    }) as unknown as DwgDimension;
  const entity = (d: DwgDimension, note = () => {}) => {
    let n = 0;
    return dwgDimensionEntity(d, false, "0", () => `d${++n}`, note) as Dim | null;
  };

  it("⛔ a LINEAR record along its own points is ALIGNED, and measures 50 when recomputed", () => {
    const d = entity(dwg(P(0, 0), P(30, 40), Math.atan2(40, 30), 50))!;
    expect([d.dimType, d.axis]).toEqual(["aligned", undefined]);
    expect(d.measurement).toBe(50);
    expect(measureDimension(d)).toBeCloseTo(50, 9);
  });

  it("on an axis it is still horizontal or vertical", () => {
    expect(entity(dwg(P(10, 20), P(34, 60), Math.PI / 2, 40))!.axis).toBe("vertical");
    expect(entity(dwg(P(10, 20), P(34, 60), 0, 24))!.axis).toBe("horizontal");
  });

  it("⛔ at an angle Draft cannot hold: aligned along that angle, COUNTED", () => {
    let noted = 0;
    const d = entity(dwg(P(0, 0), P(40, 10), Math.PI / 6, 39.64101615137755), () => noted++)!;
    expect(d.dimType).toBe("aligned");
    expect(measureDimension(d)).toBeCloseTo(39.64101615137755, 9);
    expect(noted).toBe(1);
  });
});

describe("the two readings on their own", () => {
  it("⚠ an angle written to fewer decimals than a double holds is approximated — noticed, never a wrong number", () => {
    // 53.13° for 53.130102…° is 1.8e-6 rad off, outside the 1e-6 tolerance:
    // read as the nearest aligned form, measuring along 53.13° as ezdxf would.
    const r = readRotatedDimension(P(0, 0), P(30, 40), 53.13 / DEG)!;
    expect([r.dimType, r.approximated]).toEqual(["aligned", true]);
    expect(r.measurement).toBeCloseTo(50 * Math.cos(53.13 / DEG - Math.atan2(40, 30)), 12);
    expect(Math.abs(r.measurement - 50)).toBeLessThan(1e-9);
    // And written in full, it is exact.
    expect(readRotatedDimension(P(0, 0), P(30, 40), Math.atan2(40, 30))!.approximated).toBe(false);
  });

  it("⚠ a rotated dimension measuring NOTHING at a non-axis angle is refused, not snapped", () => {
    expect(readRotatedDimension(P(0, 0), P(0, 0), 30 / DEG)).toBeNull();
    expect(readRotatedDimension(P(0, 0), P(-10, 10 * Math.sqrt(3)), 30 / DEG)).toBeNull();
  });

  it("parallel lines, a line of no length, and an arc point on the vertex have no angle", () => {
    expect(readTwoLineAngular([P(0, 0), P(10, 0)], [P(0, 5), P(10, 5)], P(5, 2))).toBeNull();
    expect(readTwoLineAngular([P(0, 0), P(0, 0)], [P(0, 0), P(10, 10)], P(5, 2))).toBeNull();
    expect(readTwoLineAngular([P(0, 0), P(10, 0)], [P(0, 0), P(10, 10)], P(0, 0))).toBeNull();
  });

  it("⚠ a line wholly on the far side of its vertex still gives a leg on the arc's ray, and on the line", () => {
    // Line 1 runs from (−30, 0) to (−10, 0); the arc point is to the RIGHT of the
    // vertex at the origin, so the leg is on the +x ray at the near end's distance.
    const r = readTwoLineAngular([P(-30, 0), P(-10, 0)], [P(0, 0), P(10, 10)], P(8, 3))!;
    close(r.vertex, P(0, 0));
    close(r.origin1, P(10, 0));
    close(r.origin2, P(10, 10));
  });
});
