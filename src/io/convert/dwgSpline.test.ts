import { expect, it } from "vitest";
import { dwgDataStreamEnd, dwgIsR2010Plus, readDwgSpline } from "./dwg";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-splines-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-splines-real.json")];

/**
 * ⚠⚠ **SPLINE — 1,769 of them, the largest type in this drawing, and the one
 * where a reader can be wrong in a way that still draws a curve.**
 *
 * The PM's caution was the right one and it is the reason this file is shaped
 * as it is: *"a spline's control points can be right while its KNOTS are wrong
 * and the curve still looks like a curve. Check the knot vector's length against
 * degree + control count + 1 before comparing any coordinate — a structural
 * check the twin cannot give you, because the DXF prints knots too and both
 * could be read the same wrong way."*
 *
 * **The identity found a real defect, and no coordinate comparison would have.**
 *
 * ## ⚠⚠ R2013 OVERRIDES THE SCENARIO THE STREAM STATES
 *
 * §20.4.40's `Scenario` says whether the record holds control points and knots
 * (1) or fit points (2). ⚠ **All 1,769 splines in this drawing state 1, and 16
 * of them mean 2** — their knot parameter is Chord rather than Custom and their
 * flags carry *"method fit points"*, which §20.4.40 says makes the scenario 2.
 *
 * Believing the stated value gave those 16 **222 knots and ZERO control
 * points** — not a spline at all. ⚠ **Their DXF twins show 15 knots and 11
 * control points as well as 9 fit points**, because the reference application
 * writes the derived curve into DXF. The DWG stores only the fit points. **That
 * is two formats
 * holding different things, not a reader losing something**, and it is why the
 * fit-point splines are compared on their fit points here.
 *
 * ## ⚠ WHAT THIS FILE COVERS, AND WHAT IT DOES NOT
 *
 * **96 of the 1,769 splines.** They carry about 43 control points each, so the
 * whole population would be 2.4 MB of base64 and a quarter of a million
 * expected numbers. The sample is **all 16 scenario-2 splines plus every 22nd
 * of the other 1,753** — an arithmetic rule, so nothing was chosen for passing.
 *
 * ⚠⚠ **The knot identity was checked on ALL 1,769 at generation time**, by a
 * second header reader in `tools/dwgObjectFixture.mjs` that shares no code with
 * `dwg.ts`, and which refuses to write the fixture if any spline breaks it.
 * **That is a gate on the generator, not a standing test** — said plainly,
 * because a claim about 1,769 backed by a test over 96 would otherwise be
 * read as covering all of them.
 */

const F = fixture as unknown as {
  version: string;
  population: number;
  scenarioTwo: number;
  identityHeld: number;
  objects: string;
  splines: {
    handle: number;
    at: number;
    length: number;
    degree: number;
    control: number[][];
    knots: number[];
    fit: number[][];
  }[];
};

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const OBJECTS = fixture ? bytesOf(F.objects) : new Uint8Array(0);
const R2010 = fixture ? dwgIsR2010Plus(F.version) : false;
/** ⚠ §20.4.40's R2013 fields ARE present here — see the scenario test below. */
const R2013 = true;
const agrees = (got: number, want: number) => Math.abs(got - want) <= 1e-12 * Math.max(1, Math.abs(want));
const read = (s: (typeof F.splines)[number]) => readDwgSpline(OBJECTS.subarray(s.at, s.at + s.length), R2010, R2013);

describePrivate("⚠⚠ SPLINE — structure before coordinates", PRIVATE, () => {
  it("the fixture says what it covers, and it is a sample", () => {
    expect([F.population, F.scenarioTwo, F.identityHeld]).toEqual([1769, 16, 1769]);
    expect(F.splines).toHaveLength(96);
  });

  it("⚠⚠ the KNOT IDENTITY holds on every scenario-1 spline in the sample", () => {
    /**
     * ⚠ `numknots === numctrlpts + degree + 1` is a property of a B-spline, not
     * of this file — **so it cannot be satisfied by reading the DWG and the DXF
     * the same wrong way.** It is checked before any coordinate below.
     */
    const wrong: string[] = [];
    for (const s of F.splines) {
      const got = read(s);
      if (!got) {
        wrong.push(`${s.handle.toString(16)}: did not decode`);
        continue;
      }
      if (got.spline.scenario !== 1) continue;
      const { knots, controlPoints, degree } = got.spline;
      if (knots.length !== controlPoints.length + degree + 1) {
        wrong.push(`${s.handle.toString(16)}: ${knots.length} knots, ${controlPoints.length} ctrl, degree ${degree}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("⚠⚠ 16 splines mean scenario 2 while saying scenario 1", () => {
    /**
     * ⚠ The reader must not be quietly correct here — the count is asserted, so
     * a reader that stopped applying §20.4.40's override would fail rather than
     * return 16 curves with no control points.
     */
    const scenarios = F.splines.map((s) => read(s)!.spline.scenario);
    expect(scenarios.filter((v) => v === 2)).toHaveLength(16);
    expect(scenarios.filter((v) => v === 1)).toHaveLength(80);
  });

  it("⚠ every spline carries its own handle, and every degree is sane", () => {
    for (const s of F.splines) {
      const got = read(s)!;
      expect(got.common.handle, `${s.handle.toString(16)}`).toBe(s.handle);
      expect(got.spline.degree).toBe(s.degree);
      expect(got.spline.degree).toBeGreaterThan(0);
    }
  });
});

describePrivate("⚠⚠ SPLINE — and then the coordinates, against the twin", PRIVATE, () => {
  it("⚠⚠ every CONTROL POINT of every scenario-1 spline, in order", () => {
    /**
     * ⚠ In order, for the same reason polyline vertices are: a spline's control
     * points are a sequence, and comparing them as a set would accept a
     * reversed hull that draws a different curve through the same space.
     */
    const wrong: string[] = [];
    for (const s of F.splines) {
      const got = read(s)!;
      if (got.spline.scenario !== 1) continue;
      if (got.spline.controlPoints.length !== s.control.length) {
        wrong.push(`${s.handle.toString(16)}: ${got.spline.controlPoints.length} control points, not ${s.control.length}`);
        continue;
      }
      const bad = got.spline.controlPoints.findIndex((p, i) => p.some((v, k) => !agrees(v, s.control[i]![k]!)));
      if (bad !== -1) wrong.push(`${s.handle.toString(16)}: control point ${bad} is ${got.spline.controlPoints[bad]!.join()} not ${s.control[bad]!.join()}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠⚠ every KNOT VALUE too — not just the count", () => {
    /**
     * ⚠⚠ **The identity above proves the knot vector is the right LENGTH. This
     * proves it is the right vector.** A reader off by a field would still
     * satisfy the identity if it read the right number of doubles from the
     * wrong place.
     */
    const wrong: string[] = [];
    for (const s of F.splines) {
      const got = read(s)!;
      if (got.spline.scenario !== 1) continue;
      if (got.spline.knots.length !== s.knots.length) {
        wrong.push(`${s.handle.toString(16)}: ${got.spline.knots.length} knots, not ${s.knots.length}`);
        continue;
      }
      const bad = got.spline.knots.findIndex((k, i) => !agrees(k, s.knots[i]!));
      if (bad !== -1) wrong.push(`${s.handle.toString(16)}: knot ${bad} is ${got.spline.knots[bad]} not ${s.knots[bad]}`);
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(wrong).toHaveLength(0);
  });

  it("⚠⚠ and the 16 fit-point splines agree on their FIT POINTS", () => {
    /**
     * ⚠ These are the ones whose DWG record holds fit points where their DXF
     * holds both fit points and a derived control hull. **The fit points are
     * what both formats actually store**, so they are what is compared.
     */
    const wrong: string[] = [];
    let checked = 0;
    for (const s of F.splines) {
      const got = read(s)!;
      if (got.spline.scenario !== 2) continue;
      checked++;
      if (got.spline.fitPoints.length !== s.fit.length) {
        wrong.push(`${s.handle.toString(16)}: ${got.spline.fitPoints.length} fit points, not ${s.fit.length}`);
        continue;
      }
      const bad = got.spline.fitPoints.findIndex((p, i) => p.some((v, k) => !agrees(v, s.fit[i]![k]!)));
      if (bad !== -1) wrong.push(`${s.handle.toString(16)}: fit point ${bad} is ${got.spline.fitPoints[bad]!.join()} not ${s.fit[bad]!.join()}`);
    }
    expect(wrong).toEqual([]);
    expect(checked, "no fit-point spline was actually checked").toBe(16);
    // ⚠ And they are not empty — the failure this replaces produced zero of them.
    expect(F.splines.filter((s) => read(s)!.spline.scenario === 2).every((s) => read(s)!.spline.fitPoints.length > 0)).toBe(true);
  });


  it("⚠⚠ THE COMPLETENESS ORACLE: the read ends exactly where the data stream does", () => {
    /**
     * ⚠⚠ **A value comparison cannot verify a field whose value is always the
     * same.** The data stream runs to one bit before the handle stream — §20.1's
     * string-stream-present bit — so a reader that has consumed **every** field
     * finishes exactly there, and one that skipped a field or read a spare one
     * does not.
     *
     * ⚠ This is what proves the fields nothing else can: every vertex in this
     * drawing has bulge 0, so comparing bulges against the twin shows only that
     * both sides read zero. **Landing on the last bit shows the bulge was read
     * from the right place.**
     */
    /**
     * ⚠ **This check did not exist when this file was written**, and for a day
     * these fixtures were truncated by a byte or two while every assertion here
     * passed. **This is the check that would have caught it** — a truncated
     * object moves where the data stream ends.
     */
    const wrong = F.splines.filter((s) => {
      const data = OBJECTS.subarray(s.at, s.at + s.length);
      return read(s)!.dataEnd !== dwgDataStreamEnd(data, R2010);
    });
    expect(wrong.map((s) => s.handle.toString(16))).toEqual([]);
  });

  it("⚠ the sample is not trivial — it spans real spline sizes", () => {
    const sizes = F.splines.filter((s) => read(s)!.spline.scenario === 1).map((s) => read(s)!.spline.controlPoints.length);
    expect(Math.max(...sizes), "no spline in the sample has many control points").toBeGreaterThan(20);
    expect(new Set(sizes).size, "every sampled spline is the same size").toBeGreaterThan(5);
  });
});
