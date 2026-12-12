import { describe, expect, it } from "vitest";
// @ts-expect-error -- a plain .mjs tool, deliberately not part of the typed source
import { triage, classify, scanSource, stripComments, stalePremises, PREMISES, unverifiable } from "./scaleTriage.mjs";

/**
 * ⚠⚠ **This tests the DETECTOR, not the total.** The count this tool produces
 * went into the register as a fact. The hand grep it replaced required a LITERAL
 * epsilon on the right of the comparison, reported 15 sites where there are 64,
 * and was invisibly blind to every tolerance behind a name. A second hand count
 * would have been two guesses agreeing; planting a site tests whether the
 * instrument can see.
 *
 * ⚠⚠ **And the planting must go through the SCANNER.** The first version of this
 * file planted a fabricated row into `classify`, which exercises the bucketing
 * and not the reading — so it would have passed on exactly the blindness that
 * made the tool necessary. The geometry-kernel session's equivalent check failed
 * on its first run TWICE, both times finding a real blind spot, which is the
 * argument for planting through the whole path.
 */
describe("the scale triage can see", () => {
  const rows = triage("src");
  const groups = classify(rows);

  it.each([
    ["a literal epsilon", "const f = (a: P, b: P) => dist(a, b) < 1e-9;", 1e-9],
    ["EPS by name", "const f = (a: P, b: P) => dist(a, b) <= EPS;", 1e-9],
    ["a bare parameter default", "const f = (a: P, b: P, tol = 3e-9) => dist(a, b) < tol;", 3e-9],
    ["a local const", "const WELD = 4e-9;\nconst f = (a: P, b: P) => dist(a, b) < WELD;", 4e-9],
    ["distSq as well as dist", "const f = (a: P, b: P, tol = 7e-9) => distSq(a, b) < tol;", 7e-9],
  ])("finds a site planted as %s, through the real scanner", (_what, src, want) => {
    const found = scanSource(src);
    expect(found).toHaveLength(1);
    expect(found[0].value).toBe(want);
    expect(classify(found).band).toHaveLength(1);
  });

  it("plants a shape that MUST land in UNRESOLVED, proving that bucket can receive", () => {
    /**
     * ⚠⚠ **Without this the "nothing unresolved" assertion is a tautology.** It
     * requires the bucket to be EMPTY, and a bucket that can never fill is empty
     * too — an over-eager RELATIVE set, or a filter that drops the line, would
     * satisfy every other check here. The kernel session hit exactly that: a
     * filter added to remove false positives skipped any line containing
     * `: number`, blinding the unresolved detector inside the very bucket
     * written to catch blindness.
     *
     * ⚠ Every other planted shape in this file RESOLVES, so all of them ask the
     * scanner the question it is built to answer. This one does not.
     */
    const found = scanSource("const f = (a: P, b: P) => dist(a, b) < mysteryTolerance;");
    expect(found).toHaveLength(1);
    expect(found[0].value).toBeNull();
    const g = classify(found);
    expect(g.unresolved).toHaveLength(1);
    expect(g.band).toEqual([]);
    expect(g.scaleFree).toEqual([]);
  });

  it("keeps every adjudication's PREMISE true, or reports it stale", () => {
    /**
     * ⚠⚠ An adjudication is a judgement made once and trusted forever. Each
     * entry in `ADJUDICATED` removes a site from the unresolved bucket by hand,
     * and if the constant it argued from changes, the verdict is silently wrong
     * about a site that may have become reachable — while the gate stays green.
     *
     * ⚠ This checks the premise, NOT the reasoning. A verdict that was wrong
     * when written stays wrong, and the two structural entries cannot be checked
     * this way at all. Listed so the gap is visible rather than assumed.
     */
    expect(stalePremises()).toEqual([]);
  });

  it("leaves NO adjudication resting on nothing an instrument can recheck", () => {
    /**
     * ⚠⚠ This was TWO and is now zero. The pick aperture and the sketch stride
     * argue from the SHAPE of the code rather than from a value, so there is no
     * constant to re-read; they carry the snippet they were written about
     * instead, taken from the geometry-kernel session whose verdicts are all of
     * that kind. The two checks are complementary and neither subsumes the
     * other: a value can move under a verdict without the line changing, and a
     * line can change without any value moving.
     *
     * ⚠ Gated at zero rather than at two, because an unverifiable judgement is
     * exactly the kind that decays into "handled" — and a count of them that is
     * allowed to be non-zero is a place for more to accumulate.
     *
     * ⚠⚠ NEITHER check tests whether a verdict was RIGHT when written. Every
     * entry in the table is still a claim with a witness, and no instrument
     * either session has can refute one.
     */
    expect(unverifiable()).toEqual([]);
    expect(PREMISES.length).toBeGreaterThanOrEqual(4);
  });

  it("does NOT invent a site from a function signature", () => {
    /**
     * ⚠ The kernel session's tool counted declarations as comparisons, because a
     * signature carries both a tolerance name and a `<` from a generic. Theirs
     * inflated by four. This anchors on `dist(`/`distSq(`, which is why it does
     * not — asserted rather than assumed, since that was luck, not design.
     */
    for (const src of [
      "export function near<T extends Point>(a: T, tol: number): boolean {",
      "export function distWithin(a: Point, b: Point, tol = EPS): boolean {",
      "  if (Math.max<number>(1, 2) < tol) return true;",
    ])
      expect(scanSource(src)).toEqual([]);
  });

  it("does not read a comparison out of a COMMENT", () => {
    expect(scanSource("// dist(p, q) < 1e-9\n/* dist(p, q) < 1e-9 */\n")).toEqual([]);
  });

  it("⚠ VACUITY FLOOR: the scan of src still finds real sites", () => {
    /**
     * ⚠⚠ **Without this, every other assertion here passes on a DEAD scanner.**
     * "Nothing unresolved" is satisfied by finding nothing at all, and a bucket
     * that empties because the scan stopped looking passes every check written
     * about its contents. Named sites rather than a bare count, so that a rename
     * reports as a failure to look rather than as a clean bill.
     */
    expect(rows.length).toBeGreaterThan(40);
    expect(groups.band.length).toBeGreaterThan(8);
    for (const known of [
      "src/engine/geometry/curveIntersect.ts",
      "src/engine/geometry/filletCurve.ts",
      "src/engine/snap/parallel.ts",
    ])
      expect(groups.band.some((r: { file: string }) => r.file === known)).toBe(true);
  });

  it("leaves NOTHING unresolved, because unresolved is not a clean bill", () => {
    /**
     * ⚠⚠ The first version of the tool folded every name it could not follow in
     * with the genuinely scale-free ones, so nine sites read as answered when
     * nothing had looked at them. If this fails, a new tolerance name has
     * appeared: adjudicate it in `ADJUDICATED` with a REASON, never by widening
     * the RELATIVE set to make the number go away.
     */
    expect(groups.unresolved.map((r: { file: string; line: number; rhs: string }) => `${r.file}:${r.line} ${r.rhs}`)).toEqual([]);
  });

  it("does not resolve a name from a DIFFERENT function's default", () => {
    // `spline.ts` has both `flatEnough(c, tol)` — the 0.01 flattening tolerance
    // — and `pointOnSpline(s, p, tol = EPS)`. A file-wide search called the
    // first one EPS and put a site four orders out of band into the in-band list.
    const flat = rows.filter((r: { file: string; line: number }) => r.file.endsWith("spline.ts") && r.line === 348);
    expect(flat.length).toBeGreaterThan(0);
    for (const r of flat) expect(r.value).toBeNull();
  });

  it("strips comments without moving any line", () => {
    const src = "a\n// dist(p, q) < 1e-9\n/* dist(p, q) < 1e-9\n   still a comment */\nb\n";
    const out = stripComments(src);
    expect(out.split("\n").length).toBe(src.split("\n").length);
    expect(out).not.toContain("1e-9");
  });
});
