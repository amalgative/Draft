import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see pluralRule.test.ts
import { writeFileSync, unlinkSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { createDrawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, type Entity } from "../scene/entity";
import { makeDimensionFields, type DimType } from "../scene/dimension";
import { measureDimension } from "../dimension/geometry";
import { dimensionPicture } from "./dimensionPicture";
import { exportDxf, dxfDimensionPoints } from "./dxf";

/**
 * ⛔⛔ **WHICH GROUP HOLDS WHICH POINT, in a DXF DIMENSION — each kind, against
 * ezdxf.**
 *
 * Until 2026-10-02 the writer put `vertex ?? origin2` in group 10 for every
 * kind, wrote the 3-point angular dimension as type 2 (the TWO-LINE angular),
 * put an ordinate's datum in 13 and its feature in 14, never wrote the
 * ordinate's leader end or X flag, and gave every linear dimension an angle of
 * 0 — so a vertical one measured X. **Not one test failed on any of it**: the
 * round trip in `dxfR2000.test.ts` asked only that a dimension came back, and
 * Draft's reader refused every kind but linear and aligned.
 *
 * ⚠⚠ The oracle is ezdxf 1.4.4, an independent implementation — its own
 * builders (`add_linear_dim`, `add_aligned_dim`, `add_angular_dim_3p`,
 * `add_radius_dim`, `add_diameter_dim`, `add_ordinate_x_dim`/`_y_dim`) were run
 * on 2026-10-02 and put each quantity in the group the table in
 * `dxfDimensionPoints` names. Here ezdxf READS Draft's file and its own
 * accessors — `get_measurement()`, the `defpoint`s — are compared with what
 * Draft drew. Absent ezdxf, the hermetic half below still runs, and the ezdxf
 * half fails if ezdxf is installed and could not read the file.
 */

type XY = { x: number; y: number };
const P = (x: number, y: number): XY => ({ x, y });

/** One sample per question a slot can answer wrong. */
const SAMPLES: { id: string; kind: DimType; o1: XY; o2: XY; at: XY; vertex?: XY; axis?: "horizontal" | "vertical" }[] = [
  { id: "linH", kind: "linear", o1: P(10, 20), o2: P(34, 60), at: P(5, 80), axis: "horizontal" },
  { id: "linV", kind: "linear", o1: P(10, 20), o2: P(34, 60), at: P(50, 5), axis: "vertical" },
  { id: "ali", kind: "aligned", o1: P(0, 0), o2: P(30, 40), at: P(-8, 6) },
  // The legs picked counter-clockwise, then CLOCKWISE, then the reflex sweep.
  { id: "angCcw", kind: "angular", o1: P(110, 0), o2: P(100, 10), at: P(107, 7), vertex: P(100, 0) },
  { id: "angCw", kind: "angular", o1: P(160, 10), o2: P(170, 0), at: P(167, 7), vertex: P(160, 0) },
  { id: "angReflex", kind: "angular", o1: P(210, 0), o2: P(200, 10), at: P(194, -8), vertex: P(200, 0) },
  // ⚠ origin1 is NOT on the placement ray, so `near` and `origin1` differ.
  { id: "rad", kind: "radial", o1: P(70, 20), o2: P(70, 20), at: P(60, 35), vertex: P(60, 20) },
  { id: "radIn", kind: "radial", o1: P(10, 100), o2: P(10, 100), at: P(3, 104), vertex: P(0, 100) },
  { id: "dia", kind: "diameter", o1: P(110, 20), o2: P(110, 20), at: P(75, 20), vertex: P(100, 20) },
  { id: "diaUp", kind: "diameter", o1: P(310, 20), o2: P(310, 20), at: P(300, 24), vertex: P(300, 20) },
  { id: "ordX", kind: "ordinate", o1: P(20, 60), o2: P(0, 0), at: P(20, 70), axis: "horizontal" },
  { id: "ordY", kind: "ordinate", o1: P(20, 60), o2: P(5, 3), at: P(30, 60), axis: "vertical" },
];

function sampleDrawing() {
  const d = createDrawing();
  for (const s of SAMPLES) {
    const fields = makeDimensionFields(s.kind, s.o1, s.o2, s.at, {
      ...(s.vertex ? { vertex: s.vertex } : {}),
      ...(s.axis ? { axis: s.axis } : {}),
    });
    d.add({ id: s.id, layerId: "0", ...DEFAULT_APPEARANCE, ...fields, measurement: measureDimension(fields) } as Entity);
  }
  return d;
}

const drawing = sampleDrawing();
const drafts = SAMPLES.map((s) => [...drawing.modelSpace().all()].find((e) => e.id === s.id)! as Extract<Entity, { type: "dimension" }>);
const text = exportDxf(drawing, "R2000").text;

/** Every DIMENSION record in ENTITIES, as code → values, in file order. */
function dimensionRecords(dxf: string): Map<number, string[]>[] {
  const lines = dxf.split(/\r?\n/);
  const out: Map<number, string[]>[] = [];
  let inEntities = false;
  let cur: Map<number, string[]> | null = null;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]!.trim());
    const value = lines[i + 1]!.trim();
    if (code === 2 && value === "ENTITIES") inEntities = true;
    if (code === 0) {
      if (value === "ENDSEC") inEntities = false;
      cur = inEntities && value === "DIMENSION" ? new Map() : null;
      if (cur) out.push(cur);
      continue;
    }
    if (cur) cur.set(code, [...(cur.get(code) ?? []), value]);
  }
  return out;
}
const records = dimensionRecords(text);
const pointOf = (r: Map<number, string[]>, code: number): XY | undefined =>
  r.has(code) ? P(Number(r.get(code)![0]), Number(r.get(code + 10)![0])) : undefined;
const recordOf = (id: string) => records[SAMPLES.findIndex((s) => s.id === id)]!;

const close = (a: XY | undefined, b: XY, digits = 9) => {
  expect(a, "the group is missing").toBeDefined();
  expect(a!.x).toBeCloseTo(b.x, digits);
  expect(a!.y).toBeCloseTo(b.y, digits);
};

describe("⛔⛔ the hermetic half: each group holds the point the table names", () => {
  it("one DIMENSION record per sample, in order", () => {
    expect(records).toHaveLength(SAMPLES.length);
  });

  it("⛔ linear: 10 on the dimension line at the second extension line, and 50 the axis", () => {
    const h = recordOf("linH");
    close(pointOf(h, 10), P(34, 80));
    close(pointOf(h, 13), P(10, 20));
    close(pointOf(h, 14), P(34, 60));
    expect(Number(h.get(50)![0])).toBe(0);
    const v = recordOf("linV");
    close(pointOf(v, 10), P(50, 60));
    // ⚠⚠ 0 until 2026-10-02: a vertical dimension went out measuring X.
    expect(Number(v.get(50)![0])).toBe(90);
  });

  it("⛔ aligned: 10 is origin2 carried onto the line through the placement point", () => {
    // (−8, 6) + 50·(0.6, 0.8) — the DWG writer's own worked value.
    close(pointOf(recordOf("ali"), 10), P(22, 46));
  });

  it("⛔ angular is type 5, 3-POINT: 10 on the arc, 15 the vertex, 13→14 counter-clockwise", () => {
    for (const id of ["angCcw", "angCw", "angReflex"]) {
      const r = recordOf(id);
      expect(Number(r.get(70)![0]) & 15, `${id} is not a 3-point angular`).toBe(5);
      expect(r.get(100)).toContain("AcDb3PointAngularDimension");
    }
    close(pointOf(recordOf("angCcw"), 10), P(107, 7));
    close(pointOf(recordOf("angCcw"), 15), P(100, 0));
    close(pointOf(recordOf("angCcw"), 13), P(110, 0));
    close(pointOf(recordOf("angCcw"), 14), P(100, 10));
    // ⚠ Picked clockwise: the legs go out exchanged, so 13→14 CCW is still 90°.
    close(pointOf(recordOf("angCw"), 13), P(170, 0));
    close(pointOf(recordOf("angCw"), 14), P(160, 10));
    // ⚠ Reflex: the sweep starts at origin2 and runs CCW through (194, −8).
    close(pointOf(recordOf("angReflex"), 13), P(200, 10));
    close(pointOf(recordOf("angReflex"), 14), P(210, 0));
  });

  it("⛔ radius: 10 the centre, 15 where the arrowhead touches — NOT origin1", () => {
    close(pointOf(recordOf("rad"), 10), P(60, 20));
    close(pointOf(recordOf("rad"), 15), P(60, 30));
    close(pointOf(recordOf("radIn"), 15), P(6, 108));
  });

  it("⛔ diameter: 10 the FAR end, 15 the near end — and the centre in neither", () => {
    close(pointOf(recordOf("dia"), 10), P(110, 20));
    close(pointOf(recordOf("dia"), 15), P(90, 20));
    close(pointOf(recordOf("diaUp"), 10), P(300, 10));
    close(pointOf(recordOf("diaUp"), 15), P(300, 30));
  });

  it("⛔ ordinate: 10 the datum, 13 the feature, 14 the leader's end, and 64 for X", () => {
    const x = recordOf("ordX");
    close(pointOf(x, 10), P(0, 0));
    close(pointOf(x, 13), P(20, 60));
    close(pointOf(x, 14), P(20, 70));
    expect(Number(x.get(70)![0]) & 64).toBe(64);
    const y = recordOf("ordY");
    close(pointOf(y, 10), P(5, 3));
    close(pointOf(y, 13), P(20, 60));
    close(pointOf(y, 14), P(30, 60));
    expect(Number(y.get(70)![0]) & 64).toBe(0);
  });

  it("⚠ a degenerate dimension writes no record — it explodes instead of guessing a point", () => {
    const d = createDrawing();
    const fields = makeDimensionFields("aligned", P(5, 5), P(5, 5), P(0, 10));
    d.add({ id: "z", layerId: "0", ...DEFAULT_APPEARANCE, ...fields, measurement: 0 } as Entity);
    expect(dxfDimensionPoints(fields as Extract<Entity, { type: "dimension" }>)).toBeNull();
    expect(dimensionRecords(exportDxf(d, "R2000").text)).toHaveLength(0);
  });
});

type EzDim = {
  type: number;
  p10: number[];
  p13: number[] | null;
  p14: number[] | null;
  p15: number[] | null;
  angle: number | null;
  measurement: number | number[];
};

/** ezdxf's reading of every DIMENSION in model space, or null when ezdxf is absent. */
function ezdxfDimensions(dxf: string): EzDim[] | null {
  const path = `${tmpdir()}/amdr-dxfdim-${Date.now()}-${Math.random().toString(36).slice(2)}.dxf`;
  writeFileSync(path, dxf);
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
    out.append({
        "type": e.dxf.dimtype, "p10": p(e, "defpoint"), "p13": p(e, "defpoint2"),
        "p14": p(e, "defpoint3"), "p15": p(e, "defpoint4"),
        "angle": e.dxf.get("angle") if e.dxf.hasattr("angle") else None,
        "measurement": [m.x, m.y] if hasattr(m, "x") else m,
    })
print(json.dumps(out))`,
        path,
      ],
      { encoding: "utf8" },
    );
    if (r.status !== 0) return null;
    return JSON.parse(r.stdout) as EzDim[];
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
const ez = ezdxfDimensions(text);
const ezOf = (id: string) => ez![SAMPLES.findIndex((s) => s.id === id)]!;
const xy = (a: number[] | null) => (a ? P(a[0]!, a[1]!) : undefined);
const DEG = 180 / Math.PI;

/** Distance from a point to the line through `a` and `b`. */
const offLine = (p: XY, a: XY, b: XY) =>
  Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);

describe("⛔⛔ the independent half: ezdxf reads Draft's DXF and agrees with what Draft drew", () => {
  it("ezdxf read the file — or is genuinely absent", () => {
    if (ez) {
      expect(ez).toHaveLength(SAMPLES.length);
      return;
    }
    expect(EZDXF_PRESENT, "ezdxf is installed and could not read Draft's DXF").toBe(false);
  });

  it("⛔ every kind: ezdxf's own measurement is Draft's", () => {
    if (!ez) return;
    for (const [i, s] of SAMPLES.entries()) {
      const draft = drafts[i]!;
      const got = ez[i]!;
      if (s.kind === "ordinate") {
        // ezdxf answers with the vector from the datum to the feature.
        const v = got.measurement as number[];
        expect(s.axis === "vertical" ? v[1] : v[0], s.id).toBeCloseTo(draft.measurement, 9);
      } else if (s.kind === "angular") {
        // ⚠ ezdxf measures 13 → 14 counter-clockwise, in degrees.
        expect(got.measurement as number, s.id).toBeCloseTo(draft.measurement * DEG, 9);
      } else if (s.kind === "aligned") {
        /**
         * ⚠ ezdxf's `measure_linear_distance` projects onto group 50 for an
         * ALIGNED record too, defaulting it to 0 — its own `add_aligned_dim`
         * writes a ROTATED record with the angle, so it never meets a type 1 without
         * one. The reference application's type 1 carries no 50 (the direction IS
         * 13→14), and nor does Draft's. So the aligned answer is ezdxf's own two
         * points.
         */
        const a = xy(got.p13)!;
        const b = xy(got.p14)!;
        expect(Math.hypot(b.x - a.x, b.y - a.y), s.id).toBeCloseTo(draft.measurement, 9);
      } else {
        expect(got.measurement as number, s.id).toBeCloseTo(draft.measurement, 9);
      }
    }
  });

  it("⛔ linear and aligned: ezdxf's 10 lies on the dimension line Draft drew", () => {
    if (!ez) return;
    for (const id of ["linH", "linV", "ali"]) {
      const i = SAMPLES.findIndex((s) => s.id === id);
      const pic = dimensionPicture(drafts[i]!, { dimStyle: (sid) => drawing.dimStyle(sid), formatMeasurement: drawing.formatMeasurement })!;
      const [a, b] = pic.geometry.dimLine[0]!;
      expect(offLine(xy(ezOf(id).p10)!, a, b), `${id}'s 10 is off its line`).toBeLessThan(1e-9);
    }
  });

  it("⛔ angular: ezdxf's vertex is Draft's, and its 10 is on Draft's arc", () => {
    if (!ez) return;
    for (const id of ["angCcw", "angCw", "angReflex"]) {
      const i = SAMPLES.findIndex((s) => s.id === id);
      const s = SAMPLES[i]!;
      close(xy(ezOf(id).p15), s.vertex!);
      const pic = dimensionPicture(drafts[i]!, { dimStyle: (sid) => drawing.dimStyle(sid), formatMeasurement: drawing.formatMeasurement })!;
      const arc = pic.geometry.dimArcs[0];
      expect(arc, `${id} drew no arc`).toBeDefined();
      const radius = arc!.radius;
      const p10 = xy(ezOf(id).p10)!;
      expect(Math.hypot(p10.x - s.vertex!.x, p10.y - s.vertex!.y), id).toBeCloseTo(radius, 9);
    }
  });

  it("⛔ radius and diameter: ezdxf's 15 is where Draft's arrowhead touches, and 10 the centre or far end", () => {
    if (!ez) return;
    for (const id of ["rad", "radIn", "dia", "diaUp"]) {
      const i = SAMPLES.findIndex((s) => s.id === id);
      const s = SAMPLES[i]!;
      const pic = dimensionPicture(drafts[i]!, { dimStyle: (sid) => drawing.dimStyle(sid), formatMeasurement: drawing.formatMeasurement })!;
      close(xy(ezOf(id).p15), pic.geometry.arrows[0]!.at);
      const p10 = xy(ezOf(id).p10)!;
      const p15 = xy(ezOf(id).p15)!;
      // Radius: 10 IS the centre. Diameter: the centre is halfway from 10 to 15.
      close(s.kind === "radial" ? p10 : P((p10.x + p15.x) / 2, (p10.y + p15.y) / 2), s.vertex!);
    }
  });

  it("⛔ ordinate: ezdxf's datum, feature, leader end and X/Y type are Draft's", () => {
    if (!ez) return;
    for (const id of ["ordX", "ordY"]) {
      const s = SAMPLES.find((x) => x.id === id)!;
      const got = ezOf(id);
      close(xy(got.p10), s.o2);
      close(xy(got.p13), s.o1);
      close(xy(got.p14), s.at);
      expect(got.type & 64 ? "horizontal" : "vertical").toBe(s.axis);
    }
  });
});
