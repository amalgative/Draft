// @ts-expect-error no @types/node in this app tsconfig; see stepImport.test.ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  curvePointAt,
  parseStepFile,
  readContext,
  readCurve,
  readPoint,
  tolerance,
  type StepContext,
  type Tolerance,
  type StepCurve,
  type StepFile,
  type StepInstance,
  type StepRecord,
  type StepValue,
} from "@amalgative/geometry-kernel";
import { compressKnots, exportStep, hasStepContent, stepReal, stepString } from "./stepExport";
import { STEP_TOLERANCE } from "./stepImport";
import { Drawing } from "../engine/scene/drawing";
import { makeLayer } from "../engine/scene/layer";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePoint,
  makePolyline,
  makeSpline,
  type Entity,
  type EntityType,
  type PolyVertex,
  type RegionEntity,
} from "../engine/scene/entity";
import { ellipsePointAt } from "../engine/geometry/ellipse";
import { bulgeToArc } from "../engine/geometry/arc";
import { pt } from "../engine/geometry/vec";

/**
 * STEP EXPORT — the writer, checked by reading it back (spec.md §13.2).
 *
 * ## ⛔⛔ WHAT THIS SUITE IS AN ORACLE FOR, AND WHAT IT IS NOT
 *
 * **Nothing here is evidence that another CAD system opens these files.** The
 * reader is Draft's own — the kernel's `parseStepFile`, `readContext` and
 * `readCurve` — so a shared misunderstanding of ISO 10303 would pass every
 * assertion below. That is openNURBS's both-ends-same-code problem in a second
 * format, and `threeDmExport.test.ts` says the same of itself.
 *
 * ## ⚠ WHAT IT IS AN ORACLE FOR, WHICH IS WORTH HAVING
 *
 * - **The reader is a calibrated instrument.** It was verified against 22 real
 *   third-party STEP files, six of them in `fixtures/step/` with a
 *   `PROVENANCE.md`, including the reference kernel's own B-spline output. It was
 *   not written to suit this writer and predates it.
 * - **The two halves share NO code.** `stepExport.ts` imports nothing from the
 *   kernel and nothing from `stepImport.ts`; every number it writes is derived
 *   from Draft's entity fields by its own arithmetic. A transposed axis, a lost
 *   weight or an arc trimmed the short way round is caught by the other half
 *   disagreeing.
 * - **STEP is TEXT.** There is no byte layout, padding, CRC or offset table to
 *   agree wrongly about — the class of defect that makes a binary round trip
 *   nearly worthless as evidence is absent here.
 *
 * ⚠ **`the oracle has teeth` below is what stops that being a claim.** It
 * corrupts one number in a written file and requires the comparison to notice;
 * a suite that cannot fail on a wrong file is measuring nothing.
 *
 * ## ⚠ WHY MOST COORDINATE ASSERTIONS ARE EXACT
 *
 * `stepReal` writes `String(x)`, which is the shortest round-trippable form of a
 * double, so a coordinate written and parsed back is the IDENTICAL double.
 * Endpoints, radii, control points, knots and weights are therefore `toBe`.
 * Only values the reader RECOMPUTES — a point evaluated from a circle's centre,
 * radius and angle — are compared with a tolerance, and then at 1e-9 in drawing
 * units against fixtures whose coordinates are of order 1 to 100, so the bound
 * is about 1e-11 relative.
 */

/**
 * ⚠ Draft's own STEP tolerance, taken through the kernel's constructor rather
 * than built as a literal — `readContext` and `readCurve` both want one, and a
 * second hand-built pair here would be a second definition of what Draft reads
 * STEP at.
 */
const TOL = ((): Tolerance => {
  const t = tolerance(STEP_TOLERANCE.modelling, STEP_TOLERANCE.tessellation);
  if (!t.ok) throw new Error("the kernel refused Draft's own STEP tolerance");
  return t.value;
})();

const ids = (): (() => string) => {
  let n = 0;
  return () => `s${++n}`;
};
const nextId = ids();
const id = (): string => nextId();

const drawingOf = (...entities: Entity[]): Drawing => {
  const d = new Drawing("part", "test");
  d.addMany(entities);
  return d;
};

// ── Walking the file the writer produced ───────────────────────────────────

const recordOf = (inst: StepInstance, name: string): StepRecord | undefined =>
  inst.records.find((r) => r.name === name);

const instanceOf = (file: StepFile, ref: number): StepInstance => {
  const found = file.instances.get(ref);
  expect(found, `#${ref} is referenced and not defined`).toBeDefined();
  return found!;
};

const refsOf = (v: StepValue | undefined): number[] => {
  expect(v?.kind, "expected a list of references").toBe("list");
  return (v as { items: readonly StepValue[] }).items.map((x) => {
    expect(x.kind).toBe("ref");
    return (x as { id: number }).id;
  });
};

const realOf = (v: StepValue | undefined): number => {
  expect(v?.kind === "real" || v?.kind === "integer", "expected a number").toBe(true);
  return (v as { value: number }).value;
};

const enumOf = (v: StepValue | undefined): string => {
  expect(v?.kind, "expected an enumeration").toBe("enum");
  return (v as { value: string }).value;
};

/** Parse the export, insisting it succeeded, and return the file and context. */
function read(text: string | null): { file: StepFile; context: StepContext } {
  expect(text, "the writer produced no text").toBeTruthy();
  const parsed = parseStepFile(text!);
  expect(parsed.ok, `the parser refused Draft's own file: ${JSON.stringify(parsed)}`).toBe(true);
  if (!parsed.ok) throw new Error("unreachable");
  const context = readContext(parsed.value, TOL);
  expect(context.ok, `no readable unit context: ${JSON.stringify(context)}`).toBe(true);
  if (!context.ok) throw new Error("unreachable");
  return { file: parsed.value, context: context.value };
}

/** The ids inside the file's one `GEOMETRIC_CURVE_SET`, in order. */
function curveSetItems(file: StepFile): number[] {
  const sets = [...file.instances.values()].filter((i) => recordOf(i, "GEOMETRIC_CURVE_SET"));
  expect(sets, "expected exactly one GEOMETRIC_CURVE_SET").toHaveLength(1);
  return refsOf(recordOf(sets[0]!, "GEOMETRIC_CURVE_SET")!.params[1]);
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * A written item as the points it passes through, in order.
 *
 * ⚠⚠ **Everything below the `TRIMMED_CURVE` and `COMPOSITE_CURVE` wrappers is
 * read by the KERNEL's `readCurve` and evaluated by its `curvePointAt`.** This
 * function only unwraps the two bounded forms the kernel's curve tier does not
 * carry — it refuses a `POLYLINE` and never sees a `COMPOSITE_CURVE` — so the
 * geometry a comparison is made against is still the reader's answer and not
 * this file's.
 *
 * ⚠ `samples` is the number of interior divisions. Endpoints alone would pass a
 * curve trimmed the long way round backwards; a midpoint is what fixes the
 * direction and the sweep.
 */
function sample(file: StepFile, context: StepContext, ref: number, samples = 8): Vec3[] {
  const inst = instanceOf(file, ref);

  const point = recordOf(inst, "CARTESIAN_POINT");
  if (point) {
    const p = readPoint(file, ref);
    expect(p.ok).toBe(true);
    return p.ok ? [p.value] : [];
  }

  const polyline = recordOf(inst, "POLYLINE");
  if (polyline) {
    return refsOf(polyline.params[1]).map((pid) => {
      const p = readPoint(file, pid);
      expect(p.ok).toBe(true);
      return p.ok ? p.value : { x: 0, y: 0, z: 0 };
    });
  }

  const composite = recordOf(inst, "COMPOSITE_CURVE");
  if (composite) {
    const out: Vec3[] = [];
    const segments = refsOf(composite.params[1]);
    segments.forEach((sid, i) => {
      const seg = instanceOf(file, sid);
      const record = recordOf(seg, "COMPOSITE_CURVE_SEGMENT");
      expect(record, "a composite curve segment that is not one").toBeDefined();
      const sameSense = enumOf(record!.params[1]) === "T";
      const parent = record!.params[2];
      expect(parent?.kind).toBe("ref");
      const span = sample(file, context, (parent as { id: number }).id, samples);
      const ordered = sameSense ? span : [...span].reverse();
      // ⚠ The shared vertex is dropped so the chain reads as one curve, which is
      // what makes an assertion about vertex COUNT meaningful.
      out.push(...(i === 0 ? ordered : ordered.slice(1)));
    });
    // ⚠ The last transition says whether the composite closes; when it does, the
    // final point is the first one and is dropped for the same reason.
    const closed = enumOf(
      recordOf(instanceOf(file, segments[segments.length - 1]!), "COMPOSITE_CURVE_SEGMENT")!
        .params[0],
    );
    if (closed !== "DISCONTINUOUS") out.pop();
    return out;
  }

  const trimmed = recordOf(inst, "TRIMMED_CURVE");
  if (trimmed) {
    const basisRef = trimmed.params[1];
    expect(basisRef?.kind).toBe("ref");
    const curve = readCurve(file, (basisRef as { id: number }).id, context);
    expect(curve.ok, `the reader refused a basis curve: ${JSON.stringify(curve)}`).toBe(true);
    if (!curve.ok) return [];
    // ⚠ Asserted rather than handled: this writer never emits `.F.`, and a test
    // that silently coped with one would stop noticing if it started to.
    expect(enumOf(trimmed.params[4]), "sense_agreement").toBe("T");
    const t1 = trimParameter(trimmed.params[2]);
    let t2 = trimParameter(trimmed.params[3]);
    /**
     * ⚠⚠ **THE WRAP, READ THE WAY THE SCHEMA DEFINES IT.** Both trims lie inside
     * the basis curve's parametric range, so an arc crossing the frame's x axis
     * has `trim_2 < trim_1` and the `.T.` sense means "forward, around the
     * period". A reader that subtracted the two would get a negative sweep.
     *
     * ⚠ Only a PERIODIC basis wraps. A line's parameter range is the whole real
     * line and `t2 < t1` on one would be a genuine reversal, so it is not
     * silently repaired.
     */
    if (t2 < t1 && (curve.value.kind === "circle" || curve.value.kind === "ellipse")) {
      t2 += Math.PI * 2;
    }
    return divide(t1, t2, samples).map((t) => curvePointAt(curve.value, t));
  }

  // A bare basis curve in the set — a full circle or ellipse, which needs no
  // trimming because its domain IS the curve.
  const curve = readCurve(file, ref, context);
  expect(curve.ok, `unrecognised item #${ref}: ${JSON.stringify(curve)}`).toBe(true);
  if (!curve.ok) return [];
  return divide(0, Math.PI * 2, samples).map((t) => curvePointAt(curve.value, t));
}

/** The `PARAMETER_VALUE(...)` inside a trimming set. */
function trimParameter(v: StepValue | undefined): number {
  expect(v?.kind, "a trimming set").toBe("list");
  const items = (v as { items: readonly StepValue[] }).items;
  const typed = items.find((x) => x.kind === "typed" && x.name === "PARAMETER_VALUE");
  expect(typed, "every trim this writer emits carries a PARAMETER_VALUE").toBeDefined();
  return realOf((typed as { items: readonly StepValue[] }).items[0]);
}

/** The `CARTESIAN_POINT` inside a trimming set, which this writer always gives. */
function trimPoint(file: StepFile, v: StepValue | undefined): Vec3 {
  const items = (v as { items: readonly StepValue[] }).items;
  const ref = items.find((x) => x.kind === "ref");
  expect(ref, "every trim this writer emits carries a point as well").toBeDefined();
  const p = readPoint(file, (ref as { id: number }).id);
  expect(p.ok).toBe(true);
  return p.ok ? p.value : { x: 0, y: 0, z: 0 };
}

const divide = (a: number, b: number, n: number): number[] =>
  Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

/** The one basis curve behind the one item written, read by the kernel. */
function onlyCurve(file: StepFile, context: StepContext): StepCurve {
  const items = curveSetItems(file);
  expect(items).toHaveLength(1);
  const inst = instanceOf(file, items[0]!);
  const trimmed = recordOf(inst, "TRIMMED_CURVE");
  const ref = trimmed ? (trimmed.params[1] as { id: number }).id : items[0]!;
  const curve = readCurve(file, ref, context);
  expect(curve.ok, JSON.stringify(curve)).toBe(true);
  if (!curve.ok) throw new Error("unreachable");
  return curve.value;
}

/**
 * ⚠ 1e-9 in DRAWING UNITS, against fixtures of order 1 to 100 — about 1e-11
 * relative. It is here for values the reader RECOMPUTES from a placement and an
 * angle; anything written verbatim is compared with `toBe`.
 */
const near = (got: number, want: number, what: string): void => {
  expect(Math.abs(got - want), `${what}: ${got} vs ${want}`).toBeLessThan(1e-9);
};

const nearPoint = (got: Vec3, want: { x: number; y: number }, what: string): void => {
  near(got.x, want.x, `${what} x`);
  near(got.y, want.y, `${what} y`);
  near(got.z, 0, `${what} z`);
};

// ── The instrument, before anything is claimed with it ──────────────────────

describe("⚠ the reader used as the oracle, proved on files Draft did not write", () => {
  it("parses a third-party reference-kernel file and reports its unit", () => {
    const text = readFileSync("fixtures/step/box-refkernel.step", "utf8");
    const parsed = parseStepFile(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const context = readContext(parsed.value, TOL);
    expect(context.ok).toBe(true);
    if (!context.ok) return;
    expect(context.value.lengthUnit.millimetres).toBe(1);
  });

  it("⚠ and reads a LINE and a CIRCLE out of one, so a green result here is not a permissive parser", () => {
    const text = readFileSync("fixtures/step/box-refkernel.step", "utf8");
    const parsed = parseStepFile(text);
    if (!parsed.ok) throw new Error("fixture unreadable");
    const context = readContext(parsed.value, TOL);
    if (!context.ok) throw new Error("fixture has no context");
    // `#27 = LINE('',#28,#29);` — the first edge of the box.
    const line = readCurve(parsed.value, 27, context.value);
    expect(line.ok && line.value.kind).toBe("line");
  });

  it("⛔ THE ORACLE HAS TEETH: one corrupted coordinate is caught", () => {
    const out = exportStep(drawingOf(makeCircle(id(), pt(10, 20), 5, "0")), "millimeters");
    // ⚠ The centre, written as `(10.,20.,0.)`. Moving it must change what the
    // reader reports — a suite that cannot fail on a wrong file measures nothing.
    const corrupt = out.text!.replace("(10.,20.,0.)", "(10.,21.,0.)");
    expect(corrupt, "the replacement found nothing to replace").not.toBe(out.text);
    const { file, context } = read(corrupt);
    const curve = onlyCurve(file, context);
    expect(curve.kind).toBe("circle");
    if (curve.kind !== "circle") return;
    expect(curve.placement.origin.y).toBe(21);
  });
});

// ── Part 21 lexical forms ──────────────────────────────────────────────────

describe("⚠ a REAL is a type, not a formatting choice", () => {
  it("writes a decimal point on a whole number", () => {
    expect(stepReal(30)).toBe("30.");
    expect(stepReal(0)).toBe("0.");
    expect(stepReal(-0)).toBe("0.");
  });

  it("normalises the exponent to the form the reference-kernel fixtures carry", () => {
    expect(stepReal(1e-7)).toBe("1.E-07");
    expect(stepReal(1.5e-7)).toBe("1.5E-07");
    expect(stepReal(1e21)).toBe("1.E+21");
  });

  it("⚠ round-trips a double exactly, which is why coordinates are compared with toBe", () => {
    for (const v of [1 / 3, Math.PI, 1e-13, 25.4, -1234.56789012345]) {
      expect(Number(stepReal(v).replace("E", "e"))).toBe(v);
    }
  });
});

describe("⚠⚠ a layer called O'Brien is the ordinary case, not a hostile one", () => {
  it("doubles an apostrophe and escapes a backslash", () => {
    expect(stepString("O'Brien")).toBe("'O''Brien'");
    expect(stepString("a\\b")).toBe("'a\\\\b'");
  });

  it("encodes a character outside the 8-bit set", () => {
    expect(stepString("Niveau—")).toBe("'Niveau\\X2\\2014\\X0\\'");
  });

  it("⚠⚠ and the parser gives the name back, so an apostrophe cannot shift every parameter after it", () => {
    const d = new Drawing("part", "test");
    d.addLayer({ ...makeLayer("O'Brien"), name: "O'Brien" });
    d.addMany([makeLine(id(), pt(0, 0), pt(10, 0), "O'Brien")]);
    const { file } = read(exportStep(d, "millimeters").text);
    const assignment = [...file.instances.values()].find((i) =>
      recordOf(i, "PRESENTATION_LAYER_ASSIGNMENT"),
    );
    expect(assignment).toBeDefined();
    const name = recordOf(assignment!, "PRESENTATION_LAYER_ASSIGNMENT")!.params[0];
    expect(name.kind).toBe("string");
    expect((name as { value: string }).value).toBe("O'Brien");
  });
});

// ── What survives a write and a read ───────────────────────────────────────

describe("a LINE goes out as a trimmed line and comes back at the same two points", () => {
  it("keeps both endpoints exactly", () => {
    const a = pt(-12.5, 3.25);
    const b = pt(48, -7.125);
    const out = exportStep(drawingOf(makeLine(id(), a, b, "0")), "millimeters");
    expect(out.objects).toBe(1);
    const { file, context } = read(out.text);
    const curve = onlyCurve(file, context);
    expect(curve.kind).toBe("line");
    const points = sample(file, context, curveSetItems(file)[0]!, 4);
    nearPoint(points[0]!, a, "start");
    nearPoint(points[points.length - 1]!, b, "end");
  });

  it("⚠ and the trim carries the endpoints VERBATIM as well, which is exact", () => {
    const a = pt(1 / 3, -2 / 7);
    const b = pt(1000.0001, 5);
    const out = exportStep(drawingOf(makeLine(id(), a, b, "0")), "millimeters");
    const { file } = read(out.text);
    const trimmed = recordOf(instanceOf(file, curveSetItems(file)[0]!), "TRIMMED_CURVE")!;
    expect(trimPoint(file, trimmed.params[2]).x).toBe(a.x);
    expect(trimPoint(file, trimmed.params[2]).y).toBe(a.y);
    expect(trimPoint(file, trimmed.params[3]).x).toBe(b.x);
    expect(trimPoint(file, trimmed.params[3]).y).toBe(b.y);
  });

  it("⚠ refuses a zero-length line rather than writing a zero VECTOR the reader rejects", () => {
    const out = exportStep(drawingOf(makeLine(id(), pt(4, 4), pt(4, 4), "0")), "millimeters");
    expect(out.objects).toBe(0);
    expect(out.skipped.get("line")).toBe(1);
    expect(out.text).toBeNull();
  });
});

describe("a POINT goes out as a CARTESIAN_POINT in the set", () => {
  it("at the coordinate it was drawn at", () => {
    const out = exportStep(drawingOf(makePoint(id(), pt(7, -9.5), "0")), "millimeters");
    const { file, context } = read(out.text);
    const points = sample(file, context, curveSetItems(file)[0]!);
    expect(points).toHaveLength(1);
    expect(points[0]!.x).toBe(7);
    expect(points[0]!.y).toBe(-9.5);
    expect(points[0]!.z).toBe(0);
  });
});

describe("a CIRCLE is a CIRCLE", () => {
  it("centre and radius come back identical", () => {
    const out = exportStep(drawingOf(makeCircle(id(), pt(30, -20), 12.5, "0")), "millimeters");
    const { file, context } = read(out.text);
    const curve = onlyCurve(file, context);
    expect(curve.kind).toBe("circle");
    if (curve.kind !== "circle") return;
    expect(curve.radius).toBe(12.5);
    expect(curve.placement.origin.x).toBe(30);
    expect(curve.placement.origin.y).toBe(-20);
  });

  it("⚠ is written UNTRIMMED — a full circle trimmed 0 to 2π reads as an arc to anything that looks", () => {
    const out = exportStep(drawingOf(makeCircle(id(), pt(0, 0), 5, "0")), "millimeters");
    const { file } = read(out.text);
    expect(recordOf(instanceOf(file, curveSetItems(file)[0]!), "CIRCLE")).toBeDefined();
  });

  it("refuses a zero radius", () => {
    const out = exportStep(drawingOf(makeCircle(id(), pt(0, 0), 0, "0")), "millimeters");
    expect(out.skipped.get("circle")).toBe(1);
  });
});

describe("⚠⚠ an ARC keeps its START and its SWEEP, which is where a writer goes wrong", () => {
  /**
   * ⚠ Three cases, and the reason each is here:
   *  - a quarter turn, the case everything passes;
   *  - a sweep over π, which a writer taking the SHORT way round gets backwards;
   *  - a sweep WRAPPING past +X, whose end parameter exceeds 2π.
   */
  const cases: readonly { name: string; start: number; end: number }[] = [
    { name: "a quarter turn", start: 0, end: Math.PI / 2 },
    { name: "the long way round", start: 0.4, end: 0.4 + Math.PI * 1.5 },
    { name: "wrapping past zero", start: Math.PI * 1.75, end: Math.PI * 0.5 },
  ];

  for (const c of cases) {
    it(`${c.name}: every sampled point matches the Draft arc`, () => {
      const center = pt(15, -4);
      const radius = 9;
      const out = exportStep(
        drawingOf(
          makeArc(id(), { center, radius, startAngle: c.start, endAngle: c.end }, "0"),
        ),
        "millimeters",
      );
      const { file, context } = read(out.text);
      expect(onlyCurve(file, context).kind).toBe("circle");

      let sweep = c.end - c.start;
      while (sweep <= 0) sweep += Math.PI * 2;
      const points = sample(file, context, curveSetItems(file)[0]!, 8);
      expect(points).toHaveLength(9);
      points.forEach((p, i) => {
        const a = c.start + (sweep * i) / 8;
        nearPoint(
          p,
          { x: center.x + radius * Math.cos(a), y: center.y + radius * Math.sin(a) },
          `${c.name} sample ${i}`,
        );
      });
    });
  }

  /**
   * ⛔⛔ **PINNED, because it is a DECISION and the first version got it wrong.**
   * Writing `start` and `start + sweep` verbatim put the lower trim at `-0.761`
   * on an ordinary filleted polyline and the upper trim above 2π on an arc
   * crossing +X, both outside the range ISO 10303-42 gives a circle. Nothing
   * failed; the file parsed and Draft read it back correctly.
   */
  it("⛔ every trim lies inside the basis curve's own parametric range", () => {
    const starts = [0, 0.4, Math.PI, Math.PI * 1.9, -3, 12];
    const sweeps = [0.1, Math.PI / 2, Math.PI * 1.5, Math.PI * 1.99];
    for (const start of starts) {
      for (const sweep of sweeps) {
        const out = exportStep(
          drawingOf(
            makeArc(id(), { center: pt(0, 0), radius: 5, startAngle: start, endAngle: start + sweep }, "0"),
          ),
          "millimeters",
        );
        const { file } = read(out.text);
        const trimmed = recordOf(instanceOf(file, curveSetItems(file)[0]!), "TRIMMED_CURVE")!;
        for (const p of [trimParameter(trimmed.params[2]), trimParameter(trimmed.params[3])]) {
          expect(p, `start ${start} sweep ${sweep}`).toBeGreaterThanOrEqual(0);
          expect(p, `start ${start} sweep ${sweep}`).toBeLessThanOrEqual(Math.PI * 2);
        }
      }
    }
  });

  it("⚠ an arc crossing the x axis has trim_2 BELOW trim_1, and .T. is what says it wraps", () => {
    const out = exportStep(
      drawingOf(
        makeArc(id(), { center: pt(0, 0), radius: 5, startAngle: Math.PI * 1.75, endAngle: Math.PI * 0.5 }, "0"),
      ),
      "millimeters",
    );
    const { file } = read(out.text);
    const trimmed = recordOf(instanceOf(file, curveSetItems(file)[0]!), "TRIMMED_CURVE")!;
    expect(trimParameter(trimmed.params[3])).toBeLessThan(trimParameter(trimmed.params[2]));
    expect(enumOf(trimmed.params[4])).toBe("T");
  });

  it("⚠ a WHOLE turn is the untrimmed circle — normalised, its two trims would be one number", () => {
    const out = exportStep(
      drawingOf(makeArc(id(), { center: pt(2, 3), radius: 5, startAngle: 1, endAngle: 1 }, "0")),
      "millimeters",
    );
    const { file } = read(out.text);
    const inst = instanceOf(file, curveSetItems(file)[0]!);
    expect(recordOf(inst, "TRIMMED_CURVE")).toBeUndefined();
    expect(recordOf(inst, "CIRCLE")).toBeDefined();
  });

  it("⚠ the angles are the STEP parameters unchanged, because the context declares RADIAN", () => {
    const out = exportStep(
      drawingOf(makeArc(id(), { center: pt(0, 0), radius: 3, startAngle: 0.4, endAngle: 1.1 }, "0")),
      "millimeters",
    );
    const { file } = read(out.text);
    const trimmed = recordOf(instanceOf(file, curveSetItems(file)[0]!), "TRIMMED_CURVE")!;
    expect(trimParameter(trimmed.params[2])).toBe(0.4);
    expect(trimParameter(trimmed.params[3])).toBe(1.1);
    expect(enumOf(trimmed.params[5]), "master_representation").toBe("PARAMETER");
  });
});

describe("⚠⚠ an ELLIPSE is an ELLIPSE — the .3dm writer beside this one has to tessellate arcs", () => {
  it("a full tilted ellipse keeps both semi-axes and the tilt", () => {
    // ⚠ A tilted, non-circular ellipse: a circle cannot distinguish a lost tilt
    // and an axis-aligned one cannot distinguish a swapped pair of axes.
    const e = { center: pt(4, 6), major: pt(3, 4), ratio: 0.5 };
    const out = exportStep(drawingOf(makeEllipse(id(), e, "0")), "millimeters");
    const { file, context } = read(out.text);
    const curve = onlyCurve(file, context);
    expect(curve.kind).toBe("ellipse");
    if (curve.kind !== "ellipse") return;
    expect(curve.major).toBe(5);
    expect(curve.minor).toBe(2.5);
    near(curve.placement.x.x, 0.6, "reference direction x");
    near(curve.placement.x.y, 0.8, "reference direction y");
  });

  it("⚠ and every sampled point of an elliptical ARC matches ellipsePointAt", () => {
    const e = { center: pt(-2, 11), major: pt(8, -3), ratio: 0.35, startParam: 0.9, endParam: 4.2 };
    const out = exportStep(drawingOf(makeEllipse(id(), e, "0")), "millimeters");
    expect(out.approximated.size, "an elliptical arc is EXACT here, not approximated").toBe(0);
    const { file, context } = read(out.text);
    const points = sample(file, context, curveSetItems(file)[0]!, 8);
    points.forEach((p, i) => {
      const t = 0.9 + ((4.2 - 0.9) * i) / 8;
      nearPoint(p, ellipsePointAt(e, t), `elliptical arc sample ${i}`);
    });
  });

  it("refuses a degenerate ellipse rather than writing a zero semi-axis", () => {
    const out = exportStep(
      drawingOf(makeEllipse(id(), { center: pt(0, 0), major: pt(5, 0), ratio: 0 }, "0")),
      "millimeters",
    );
    expect(out.skipped.get("ellipse")).toBe(1);
  });
});

describe("⚠⚠ a NURBS spline, and the RATIONAL form that a naive writer silently ruins", () => {
  const controls = [pt(0, 0), pt(10, 20), pt(30, 20), pt(40, 0)];
  const knots = [0, 0, 0, 0, 1, 1, 1, 1];

  it("a polynomial spline keeps degree, control net and knots exactly", () => {
    const s = makeSpline(id(), { points: controls, closed: false }, "0", {
      degree: 3,
      controls,
      knots,
    });
    const out = exportStep(drawingOf(s), "millimeters");
    expect(out.approximated.size, "a control-vertex spline is exact").toBe(0);
    const { file, context } = read(out.text);
    const curve = onlyCurve(file, context);
    expect(curve.kind).toBe("bspline");
    if (curve.kind !== "bspline") return;
    expect(curve.curve.degree).toBe(3);
    expect(curve.curve.controls.map((c) => [c.x, c.y])).toEqual(controls.map((c) => [c.x, c.y]));
    expect([...curve.curve.knots]).toEqual(knots);
  });

  it("⚠ the simple record, not a complex instance with weights of 1", () => {
    const s = makeSpline(id(), { points: controls, closed: false }, "0", {
      degree: 3,
      controls,
      knots,
    });
    const { file } = read(exportStep(drawingOf(s), "millimeters").text);
    const inst = instanceOf(file, curveSetItems(file)[0]!);
    expect(inst.records.map((r) => r.name)).toEqual(["B_SPLINE_CURVE_WITH_KNOTS"]);
  });

  it("⛔⛔ a RATIONAL spline keeps its weights, and is written as a COMPLEX instance", () => {
    const w = [1, 0.4, 0.9, 1];
    const s = makeSpline(id(), { points: controls, closed: false }, "0", {
      degree: 3,
      controls,
      knots,
      weights: w,
    });
    const { file, context } = read(exportStep(drawingOf(s), "millimeters").text);
    const inst = instanceOf(file, curveSetItems(file)[0]!);
    // ⚠⚠ The split is the whole point: the degree and control points live in
    // `B_SPLINE_CURVE` and ONLY the knots in `B_SPLINE_CURVE_WITH_KNOTS`. A
    // writer that emitted the simple record plus a weight list would put the
    // degree where a reader expects one and the weights where none is.
    expect(inst.records.map((r) => r.name).sort()).toEqual([
      "BOUNDED_CURVE",
      "B_SPLINE_CURVE",
      "B_SPLINE_CURVE_WITH_KNOTS",
      "CURVE",
      "GEOMETRIC_REPRESENTATION_ITEM",
      "RATIONAL_B_SPLINE_CURVE",
      "REPRESENTATION_ITEM",
    ].sort());
    const curve = onlyCurve(file, context);
    expect(curve.kind).toBe("bspline");
    if (curve.kind !== "bspline") return;
    expect(curve.curve.degree).toBe(3);
    expect([...(curve.curve.weights ?? [])]).toEqual(w);
    expect(curve.curve.controls.map((c) => c.x)).toEqual(controls.map((c) => c.x));
  });

  it("⚠⚠ a FIT-POINT spline is a POLYLINE and is SAID to be — fit points are not control points", () => {
    const s = makeSpline(id(), { points: [pt(0, 0), pt(5, 8), pt(12, 2)], closed: false }, "0");
    const out = exportStep(drawingOf(s), "millimeters");
    expect(out.approximated.get("splineFit")).toBe(1);
    const { file } = read(out.text);
    expect(recordOf(instanceOf(file, curveSetItems(file)[0]!), "POLYLINE")).toBeDefined();
  });

  it("⚠ a knot vector of the wrong length is not written as a curve of the wrong degree", () => {
    const s = makeSpline(id(), { points: controls, closed: false }, "0", {
      degree: 3,
      controls,
      knots: [0, 0, 1, 1],
    });
    const out = exportStep(drawingOf(s), "millimeters");
    expect(out.approximated.get("splineFit")).toBe(1);
  });

  it("compressKnots is the inverse of the expansion the reader does", () => {
    const { values, multiplicities } = compressKnots([0, 0, 0, 0.5, 1, 1, 1]);
    expect(values).toEqual([0, 0.5, 1]);
    expect(multiplicities).toEqual([3, 1, 3]);
    const expanded: number[] = [];
    values.forEach((v, i) => {
      for (let k = 0; k < multiplicities[i]!; k++) expanded.push(v);
    });
    expect(expanded).toEqual([0, 0, 0, 0.5, 1, 1, 1]);
  });
});

describe("a POLYLINE", () => {
  const square: PolyVertex[] = [
    { x: 0, y: 0, bulge: 0 },
    { x: 10, y: 0, bulge: 0 },
    { x: 10, y: 6, bulge: 0 },
    { x: 0, y: 6, bulge: 0 },
  ];

  it("open: the vertices, in order, and nothing added", () => {
    const out = exportStep(drawingOf(makePolyline(id(), square, false, "0")), "millimeters");
    const { file, context } = read(out.text);
    const points = sample(file, context, curveSetItems(file)[0]!);
    expect(points.map((p) => [p.x, p.y])).toEqual(square.map((v) => [v.x, v.y]));
  });

  it("⚠ closed: STEP has no closed flag, so the first point REPEATS", () => {
    const out = exportStep(drawingOf(makePolyline(id(), square, true, "0")), "millimeters");
    const { file, context } = read(out.text);
    const points = sample(file, context, curveSetItems(file)[0]!);
    expect(points).toHaveLength(5);
    expect([points[4]!.x, points[4]!.y]).toEqual([0, 0]);
  });
});

describe("⚠⚠ a BULGED polyline stays CURVED — a bulge is a circular arc and this format holds one", () => {
  /** The arc a bulged span really is, from Draft's own `bulgeToArc`. */
  const midOf = (a: PolyVertex, b: PolyVertex): { x: number; y: number } => {
    const arc = bulgeToArc(a, b, a.bulge)!;
    let sweep = arc.endAngle - arc.startAngle;
    while (sweep <= 0) sweep += Math.PI * 2;
    const t = arc.startAngle + sweep / 2;
    return {
      x: arc.center.x + arc.radius * Math.cos(t),
      y: arc.center.y + arc.radius * Math.sin(t),
    };
  };

  it("a COMPOSITE_CURVE, not a chord list", () => {
    const v: PolyVertex[] = [
      { x: 0, y: 0, bulge: 0.5 },
      { x: 10, y: 0, bulge: 0 },
      { x: 10, y: 8, bulge: 0 },
    ];
    const out = exportStep(drawingOf(makePolyline(id(), v, false, "0")), "millimeters");
    expect(out.approximated.size, "no loss: the arc is written as an arc").toBe(0);
    const { file } = read(out.text);
    expect(recordOf(instanceOf(file, curveSetItems(file)[0]!), "COMPOSITE_CURVE")).toBeDefined();
  });

  /**
   * ⛔⛔ **A NEGATIVE bulge is the case that catches `same_sense`.** `bulgeToArc`
   * returns the arc stored CCW, so a clockwise span comes back running from `b`
   * to `a`; written with `same_sense` of `.T.` the composite's segments zig-zag
   * while still forming a closed-looking curve.
   */
  for (const bulge of [0.5, -0.5, 1, -0.2]) {
    it(`bulge ${bulge}: the span runs a→b and passes through the arc's midpoint`, () => {
      const v: PolyVertex[] = [
        { x: 2, y: 3, bulge },
        { x: 14, y: 3, bulge: 0 },
        { x: 14, y: 12, bulge: 0 },
      ];
      const out = exportStep(drawingOf(makePolyline(id(), v, false, "0")), "millimeters");
      const { file, context } = read(out.text);
      const points = sample(file, context, curveSetItems(file)[0]!, 2);
      // Two samples per span, three spans-worth of points minus the shared ones:
      // the first span contributes 3, the two straight ones 2 each.
      nearPoint(points[0]!, v[0]!, "start");
      nearPoint(points[1]!, midOf(v[0]!, v[1]!), `bulge ${bulge} midpoint`);
      nearPoint(points[2]!, v[1]!, "second vertex");
      nearPoint(points[points.length - 1]!, v[2]!, "end");
    });

    it(`bulge ${bulge}: the written endpoints are the drafter's vertices EXACTLY`, () => {
      // ⚠ The cartesian half of the trim used to be recomputed from the derived
      // centre and radius: measured, `-2` came back `-2.0000000000000004`, so
      // the arc's endpoint and its neighbour's start disagreed by an ulp.
      const v: PolyVertex[] = [
        { x: 2, y: 3, bulge },
        { x: 14, y: -2, bulge: 0 },
        { x: 14, y: 12, bulge: 0 },
      ];
      const out = exportStep(drawingOf(makePolyline(id(), v, false, "0")), "millimeters");
      const { file } = read(out.text);
      const composite = recordOf(instanceOf(file, curveSetItems(file)[0]!), "COMPOSITE_CURVE")!;
      const segment = recordOf(
        instanceOf(file, refsOf(composite.params[1])[0]!),
        "COMPOSITE_CURVE_SEGMENT",
      )!;
      const arcTrim = recordOf(
        instanceOf(file, (segment.params[2] as { id: number }).id),
        "TRIMMED_CURVE",
      )!;
      const written = [trimPoint(file, arcTrim.params[2]), trimPoint(file, arcTrim.params[3])];
      // `bulgeToArc` stores CCW, so a negative bulge names the vertices the
      // other way round; both must be present, exactly.
      expect(written.map((p) => [p.x, p.y]).sort()).toEqual(
        [
          [v[0]!.x, v[0]!.y],
          [v[1]!.x, v[1]!.y],
        ].sort(),
      );
    });
  }

  it("⚠ closed: the last transition says so, and the loop closes on its first vertex", () => {
    const v: PolyVertex[] = [
      { x: 0, y: 0, bulge: 0.3 },
      { x: 10, y: 0, bulge: 0 },
      { x: 10, y: 10, bulge: -0.4 },
      { x: 0, y: 10, bulge: 0 },
    ];
    const out = exportStep(drawingOf(makePolyline(id(), v, true, "0")), "millimeters");
    const { file, context } = read(out.text);
    const composite = recordOf(instanceOf(file, curveSetItems(file)[0]!), "COMPOSITE_CURVE")!;
    const segments = refsOf(composite.params[1]);
    expect(segments, "one segment per span, including the closing one").toHaveLength(4);
    const last = recordOf(
      instanceOf(file, segments[3]!),
      "COMPOSITE_CURVE_SEGMENT",
    )!;
    // `composite_curve.closed_curve` is DERIVED from this flag; it is the only
    // thing in the file that says the loop closes.
    expect(enumOf(last.params[0])).toBe("CONTINUOUS");
    const points = sample(file, context, curveSetItems(file)[0]!, 1);
    nearPoint(points[0]!, v[0]!, "first vertex");
  });

  it("refuses the whole loop when a span has no length, rather than writing a gap", () => {
    const v: PolyVertex[] = [
      { x: 0, y: 0, bulge: 0 },
      { x: 0, y: 0, bulge: 0.5 },
      { x: 5, y: 0, bulge: 0 },
    ];
    const out = exportStep(drawingOf(makePolyline(id(), v, false, "0")), "millimeters");
    expect(out.skipped.get("polyline")).toBe(1);
  });
});

describe("⚠ a REGION goes out as its boundary loops, and the AREA does not travel", () => {
  const region = (): RegionEntity => ({
    id: id(),
    type: "region",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    loops: [
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 20, y: 0, bulge: 0 },
        { x: 20, y: 20, bulge: 0 },
        { x: 0, y: 20, bulge: 0 },
      ],
      [
        { x: 8, y: 8, bulge: 1 },
        { x: 12, y: 8, bulge: 1 },
      ],
    ],
  });

  it("one entity becomes one curve per loop, and the loss is named once", () => {
    const out = exportStep(drawingOf(region()), "millimeters");
    expect(out.objects, "outer boundary and one hole").toBe(2);
    expect(out.approximated.get("regionBoundary")).toBe(1);
    const { file } = read(out.text);
    expect(curveSetItems(file)).toHaveLength(2);
  });

  it("⛔⛔ a region whose HOLE will not build is refused WHOLE, not written as a solid outline", () => {
    const r = region();
    /**
     * ⚠ A BULGED span of zero length, which is what actually refuses: the arc
     * is degenerate, the straight fallback has no direction, and
     * `compositeCurve` returns null for the whole loop.
     *
     * ⚠⚠ The first version of this used two coincident vertices with NO bulge,
     * and it measured nothing: that loop takes the `POLYLINE` path, which
     * writes the points it was given, so the region exported with two objects
     * and the test read as a passing refusal that never happened.
     */
    r.loops[1] = [
      { x: 8, y: 8, bulge: 0.5 },
      { x: 8, y: 8, bulge: 0.5 },
    ];
    const out = exportStep(drawingOf(r), "millimeters");
    // ⚠ The outer boundary alone would be a part that reads SOLID where it has
    // a hole — the one outcome a machine shop cannot recover from.
    expect(out.objects).toBe(0);
    expect(out.skipped.get("region")).toBe(1);
    expect(out.approximated.get("regionBoundary")).toBeUndefined();
    expect(out.text).toBeNull();
  });

  it("⚠ and the hole's bulges stay arcs — a circular hole is not facets", () => {
    const { file } = read(exportStep(drawingOf(region()), "millimeters").text);
    const hole = instanceOf(file, curveSetItems(file)[1]!);
    expect(recordOf(hole, "COMPOSITE_CURVE")).toBeDefined();
  });
});

// ── Units, layers, and the whole file ──────────────────────────────────────

describe("⚠⚠ the unit is DECLARED and the coordinates do not move", () => {
  const cases: readonly { unit: Parameters<typeof exportStep>[1]; mm: number }[] = [
    { unit: "millimeters", mm: 1 },
    { unit: "centimeters", mm: 10 },
    { unit: "meters", mm: 1000 },
    { unit: "inches", mm: 25.4 },
    { unit: "feet", mm: 304.8 },
  ];

  for (const c of cases) {
    it(`${c.unit}: the file says ${c.mm} mm per unit and the line is still 30 long`, () => {
      const out = exportStep(drawingOf(makeLine(id(), pt(0, 0), pt(30, 0), "0")), c.unit);
      const { file, context } = read(out.text);
      expect(context.lengthUnit.millimetres).toBe(c.mm);
      const points = sample(file, context, curveSetItems(file)[0]!, 1);
      expect(points[points.length - 1]!.x).toBe(30);
    });
  }

  it("⚠ unitless has no STEP spelling: millimetres are declared and the drafter is TOLD", () => {
    const out = exportStep(drawingOf(makeLine(id(), pt(0, 0), pt(30, 0), "0")), "unitless");
    expect(out.unitAssumed).toBe(true);
    expect(out.unit).toBe("unitless");
    const { context } = read(out.text);
    expect(context.lengthUnit.millimetres).toBe(1);
  });

  it("⚠ every other unit reports no assumption, so the channel means something", () => {
    for (const c of cases) {
      expect(exportStep(drawingOf(makePoint(id(), pt(0, 0), "0")), c.unit).unitAssumed).toBe(false);
    }
  });

  it("the declared accuracy is the one Draft asks of files it READS", () => {
    const out = exportStep(drawingOf(makePoint(id(), pt(1, 1), "0")), "millimeters");
    const { context } = read(out.text);
    // ⚠ `readContext` takes the COARSER of the caller's tolerance and the file's,
    // so a looser declaration here would make Draft read its own output more
    // coarsely than it wrote it. They are equal, so the caller's stands.
    expect(context.tolerance.modelling).toBe(STEP_TOLERANCE.modelling);
  });
});

describe("⚠ layers: the NAME travels and nothing else about a layer does", () => {
  const twoLayers = (): Drawing => {
    const d = new Drawing("part", "test");
    d.addLayer({ ...makeLayer("Walls"), name: "Walls", color: "#ff0000" });
    d.addLayer({ ...makeLayer("Grid"), name: "Grid" });
    d.addMany([
      makeLine(id(), pt(0, 0), pt(1, 0), "Walls"),
      makeLine(id(), pt(0, 1), pt(1, 1), "Walls"),
      makeLine(id(), pt(0, 2), pt(1, 2), "Grid"),
    ]);
    return d;
  };

  it("one PRESENTATION_LAYER_ASSIGNMENT per layer that holds geometry", () => {
    const out = exportStep(twoLayers(), "millimeters");
    expect(out.layers).toBe(2);
    const { file } = read(out.text);
    const assignments = [...file.instances.values()].filter((i) =>
      recordOf(i, "PRESENTATION_LAYER_ASSIGNMENT"),
    );
    expect(assignments).toHaveLength(2);
    const names = assignments
      .map((a) => recordOf(a, "PRESENTATION_LAYER_ASSIGNMENT")!.params[0])
      .map((v) => (v as { value: string }).value)
      .sort();
    expect(names).toEqual(["Grid", "Walls"]);
    const walls = assignments.find(
      (a) =>
        ((recordOf(a, "PRESENTATION_LAYER_ASSIGNMENT")!.params[0] as { value: string }).value) ===
        "Walls",
    )!;
    expect(refsOf(recordOf(walls, "PRESENTATION_LAYER_ASSIGNMENT")!.params[2])).toHaveLength(2);
  });

  it("⚠⚠ counts the lost appearance only for a layer moved off its defaults", () => {
    // `Walls` has a colour; `Grid` is untouched. A loss line on every layer of
    // every export teaches a drafter to skip the channel.
    expect(exportStep(twoLayers(), "millimeters").approximated.get("layerAppearance")).toBe(1);
  });

  it("⚠ a layer with nothing on it gets no record — the schema refuses an empty assignment", () => {
    const d = twoLayers();
    d.addLayer({ ...makeLayer("Empty"), name: "Empty" });
    expect(exportStep(d, "millimeters").layers).toBe(2);
  });

  it("⚠ an entity whose layer the drawing does not list is still WRITTEN, and said", () => {
    const d = new Drawing("part", "test");
    d.addMany([makeLine(id(), pt(0, 0), pt(1, 0), "Gone")]);
    const out = exportStep(d, "millimeters");
    expect(out.objects).toBe(1);
    expect(out.approximated.get("layerMissing")).toBe(1);
    expect(out.layers).toBe(1);
  });
});

describe("⛔ what this writer REFUSES, by name", () => {
  /**
   * ⚠⚠ Solids and surfaces are the deliberate refusals, and they are the reason
   * this file exists in the shape it does. A `MANIFOLD_SOLID_BREP` with an
   * inconsistent face sense OPENS — it draws, it measures, and its volume is
   * wrong — and nobody downstream can catch it.
   */
  /**
   * ⚠⚠ **THE UNION IS ENUMERATED BY THE COMPILER, not by a list somebody keeps
   * up to date.** `satisfies Record<EntityType, boolean>` means a new Draft
   * entity type fails to TYPECHECK here until somebody says whether STEP writes
   * it — `entityTypeName.test.ts` and `rendererCensus.test.ts` use the same
   * device, and §6.3's lesson is that a guard derived from a hand-written list
   * is blind to whatever that list forgot.
   *
   * ⚠ `npx vitest run` does NOT typecheck, so this is only load-bearing under
   * `tsc --noEmit`. The runtime comparison below is what makes it bite in both.
   */
  const WRITES: Record<EntityType, boolean> = {
    line: true,
    point: true,
    circle: true,
    arc: true,
    ellipse: true,
    polyline: true,
    spline: true,
    region: true,
    solid: true,
    surface: true,
    xline: false,
    text: false,
    dimension: false,
    blockref: false,
    hatch: false,
    viewport: false,
    array: false,
    table: false,
    underlay: false,
    image: false,
  } satisfies Record<EntityType, boolean>;

  const REFUSED = (Object.keys(WRITES) as EntityType[]).filter((t) => !WRITES[t]);

  /**
   * ⚠⚠ **A TYPE TAG AND NOTHING ELSE, IN A DRAWING THAT IS NOT A `Drawing`.**
   *
   * A real `Drawing` cannot hold these: `addMany` indexes every entity and
   * `entityBounds` reads `a.x` off a line and `primitive.kind` off a solid, so a
   * tag-only stub throws before the exporter ever sees it — measured, not
   * assumed. Building a valid instance of all twelve refused types would be a
   * second fixture library, and **what is under test is the type SWITCH**: only
   * `e.type` is read on the path these take, so a tag is a sufficient and honest
   * representative of the type.
   *
   * ⚠ The stub supplies only what `exportStep` reaches on an empty result —
   * `modelSpace().all()`. Everything else is reached only once something has
   * been written, which by construction never happens here.
   */
  const stubDrawing = (...entities: Entity[]): Drawing =>
    ({
      name: "stub",
      modelSpace: () => ({ all: () => entities }),
      layer: () => undefined,
      layers: () => [],
    }) as unknown as Drawing;

  it("names each one under DRAFT's own type name, which is what the properties panel shows", () => {
    for (const type of REFUSED) {
      const entity = { id: id(), type, layerId: "0", ...DEFAULT_APPEARANCE } as unknown as Entity;
      const out = exportStep(stubDrawing(entity), "millimeters");
      expect(out.unsupported.get(type), `${type} is not reported`).toBe(1);
      expect(out.objects).toBe(0);
      expect(out.text).toBeNull();
    }
  });

  it("⚠⚠ hasStepContent AGREES with the switch, or Draft opens a dialog to write nothing", () => {
    for (const type of Object.keys(WRITES) as EntityType[]) {
      const entity = { id: id(), type, layerId: "0", ...DEFAULT_APPEARANCE } as unknown as Entity;
      expect(hasStepContent(stubDrawing(entity)), `${type}`).toBe(WRITES[type]);
    }
  });

  it("an empty drawing produces no file at all", () => {
    const out = exportStep(new Drawing("part", "test"), "millimeters");
    expect(out.text).toBeNull();
    expect(hasStepContent(new Drawing("part", "test"))).toBe(false);
  });
});

describe("⚠ the whole file, once", () => {
  const everything = (): Drawing => {
    const controls = [pt(0, 0), pt(4, 9), pt(11, 9), pt(15, 0)];
    return drawingOf(
      makeLine(id(), pt(0, 0), pt(30, 0), "0"),
      makePoint(id(), pt(5, 5), "0"),
      makeCircle(id(), pt(20, 20), 6, "0"),
      makeArc(id(), { center: pt(0, 20), radius: 4, startAngle: 0.2, endAngle: 2.9 }, "0"),
      makeEllipse(id(), { center: pt(40, 10), major: pt(6, 2), ratio: 0.6 }, "0"),
      makePolyline(
        id(),
        [
          { x: 0, y: -10, bulge: 0 },
          { x: 10, y: -10, bulge: 0.4 },
          { x: 10, y: -2, bulge: 0 },
        ],
        false,
        "0",
      ),
      makeSpline(id(), { points: controls, closed: false }, "0", {
        degree: 3,
        controls,
        knots: [0, 0, 0, 0, 1, 1, 1, 1],
      }),
    );
  };

  it("parses, holds seven items, and reports no loss it did not take", () => {
    const out = exportStep(everything(), "millimeters", { now: new Date(0) });
    expect(out.objects).toBe(7);
    expect(out.skipped.size).toBe(0);
    expect(out.unsupported.size).toBe(0);
    expect([...out.approximated.keys()]).toEqual([]);
    const { file } = read(out.text);
    expect(curveSetItems(file)).toHaveLength(7);
  });

  it("⚠ the header names the schema, the timestamp has no fraction and no zone", () => {
    const out = exportStep(everything(), "millimeters", { now: new Date(Date.UTC(2026, 8, 19, 10, 30, 0)) });
    expect(out.text!.startsWith("ISO-10303-21;\nHEADER;\n")).toBe(true);
    expect(out.text).toContain("AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }");
    expect(out.text).toContain("'2026-09-19T10:30:00'");
    expect(out.text!.endsWith("ENDSEC;\nEND-ISO-10303-21;\n")).toBe(true);
  });

  it("⚠ every item in the set is reachable and every reference resolves", () => {
    // `parseStepFile` refuses a dangling reference outright, so parsing at all is
    // the structural check; this asserts the wrapper chain as well.
    const { file, context } = read(exportStep(everything(), "millimeters").text);
    for (const ref of curveSetItems(file)) {
      expect(sample(file, context, ref, 2).length, `#${ref} produced no points`).toBeGreaterThan(0);
    }
    const shapes = [...file.instances.values()].filter((i) =>
      recordOf(i, "GEOMETRICALLY_BOUNDED_WIREFRAME_SHAPE_REPRESENTATION"),
    );
    expect(shapes, "one wireframe shape representation").toHaveLength(1);
    // ⚠ Items are the curve SET alone: the schema's own rule admits points,
    // curves, vertices, edges and geometric sets, and an AXIS2_PLACEMENT_3D —
    // which a SOLID representation carries as its origin — fails it.
    expect(
      refsOf(recordOf(shapes[0]!, "GEOMETRICALLY_BOUNDED_WIREFRAME_SHAPE_REPRESENTATION")!.params[1]),
    ).toHaveLength(1);
  });

  it("emits AP214 COLOUR_RGB and STYLED_ITEM for colored or material-assigned 3D solids", () => {
    const d = new Drawing("colored-solid", "test");
    d.add({
      id: id(),
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      color: "#cc6633",
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: { kind: "box", length: 10, width: 8, height: 6 },
    });
    const out = exportStep(d, "millimeters", { now: new Date(0) });
    expect(out.solids).toBe(1);
    expect(out.text).toContain("COLOUR_RGB");
    expect(out.text).toContain("STYLED_ITEM");
    expect(out.text).toContain("MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION");
    expect(out.text).toContain("MANIFOLD_SOLID_BREP");
    const parsed = parseStepFile(out.text!);
    expect(parsed.ok).toBe(true);
  });
});
