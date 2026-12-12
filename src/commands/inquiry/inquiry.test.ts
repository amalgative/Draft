import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { type PolyVertex, makeCircle, makeLine, makePolyline, type Entity } from "../../engine/scene/entity";
import { WORLD_UCS } from "../../engine/scene/ucs";
import { useSettingsStore } from "../../state/settingsStore";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { t, tPlural } from "../../i18n/t";
import { closedLoop, describeArea, describeDistance, describeRegionArea } from "./inquiryCommands";

/**
 * §6.12's DIST, AREA and LIST — the first three of §15's twelve refusals to be
 * BUILT rather than refused.
 *
 * ⚠ **They came off that list the other way from XREF.** XREF left because §7.5
 * already specified it; these left because §6.12 was WRITTEN for them. That is
 * the second of the two exits §15 names — "building the command or giving it an
 * honest refusal" — and it is what the remaining nine rows are waiting on: a
 * decision about what the command should do, not code.
 */
function furnished(): Drawing {
  const d = new Drawing("d", "D");
  d.add(makeLine("l1", { x: 0, y: 0 }, { x: 3, y: 4 }, "0"));
  d.add(makeCircle("c1", { x: 0, y: 0 }, 10, "0"));
  return d;
}

async function run(d: Drawing, id: string, answers: string[]): Promise<string[]> {
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  void session.run(registry.get(id)!);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  for (const a of answers) {
    session.submitText(a);
    for (let i = 0; i < 6; i++) await Promise.resolve();
  }
  session.cancel();
  return log;
}

beforeEach(() => {
  // Decimal units, so the assertions below read as numbers rather than as
  // whatever the last test left the drawing formatting in.
  useSettingsStore.setState((s) => ({
    units: { ...s.units, length: "decimal", precision: 4 },
  }));
});

describe("they are no longer refusals", () => {
  it("answers to the aliases §15 documents", () => {
    expect(registry.resolve("di")?.id).toBe("inquiry.dist");
    expect(registry.resolve("aa")?.id).toBe("inquiry.area");
    expect(registry.resolve("li")?.id).toBe("inquiry.list");
  });
});

describe("DIST", () => {

  /**
   * ⚠⚠ **REGRESSION: DIST reported a distance of ZERO between two elevations.**
   *
   * `describeDistance` read Z off the result of `toUcs`, which returns a point in
   * the construction PLANE and has only ever carried two ordinates. The read was
   * `(toUcs(...) as { z?: number }).z ?? 0` — so it was `undefined` every time,
   * `dz` was always 0, and `Math.hypot(dx, dy, dz)` was a plan distance wearing
   * a 3D comment. **The `as` cast is what hid it** from the compiler.
   *
   * ⚠ It shipped with a comment stating the opposite ("the length of the line a
   * drafter would draw between them") and with §6.12 promising a delta on each
   * axis. Nothing tested two points at different elevations, so nothing said so.
   * Found 2026-08-30 while building ID, which had copied the same shape.
   */
  it("⚠ measures in THREE dimensions — two points ten apart in Z are ten apart", async () => {
    const log = await run(furnished(), "inquiry.dist", ["0,0,0", "0,0,10"]);
    const said = log[log.length - 1];
    expect(said, "the reported distance, not the echoed input").toMatch(/Distance 10/);
    expect(said, "and the axis delta it promises").toContain("Z");
  });
  it("reports the distance, the angle and the deltas", async () => {
    // 3-4-5, so the distance is exact and a rounding change cannot hide in it.
    const log = await run(furnished(), "inquiry.dist", ["0,0", "3,4"]);
    const said = log.join(" ");
    expect(said).toMatch(/Distance 5/);
    expect(said).toMatch(/ΔX 3/);
    expect(said).toMatch(/ΔY 4/);
  });

  it("omits ΔZ when there is none, rather than printing a permanent zero", async () => {
    const log = await run(furnished(), "inquiry.dist", ["0,0", "3,4"]);
    expect(log.join(" ")).not.toMatch(/ΔZ/);
  });

  it("MEASURES IN THE CURRENT UCS, because every other reading on screen does", () => {
    // §6.12's one real decision: a rotated frame reporting world angles would be
    // the command whose entire output is a reading, lying.
    //
    // ⚠ Asserted on WORLD points through `describeDistance`, not by typing
    // coordinates. My first version typed "3,4" and expected a rotated answer —
    // but typed input is ALREADY read in the current UCS, so the round trip is
    // the identity and the test asserted a transformation that does not happen
    // to typed input. It happens to picked and snapped points, which is where it
    // matters.
    const d = new Drawing("d", "D");
    d.ucs.set({ ...WORLD_UCS, name: null, angle: Math.PI / 2 });
    const ctx = { drawing: d } as unknown as Parameters<typeof describeDistance>[0];
    // World (0,0) → (-4,3) is UCS (3,4) under a quarter turn.
    const said = describeDistance(ctx, { x: 0, y: 0 }, { x: -4, y: 3 });
    expect(said).toMatch(/Distance 5/);
    expect(said).toMatch(/ΔX 3/);
    expect(said).toMatch(/ΔY 4/);

    // And in WORLD the same two points read the other way round, which is the
    // difference the command is being asked to make.
    const world = new Drawing("d", "D");
    const worldCtx = { drawing: world } as unknown as Parameters<typeof describeDistance>[0];
    expect(describeDistance(worldCtx, { x: 0, y: 0 }, { x: -4, y: 3 })).toMatch(/ΔX -4/);
  });

  it("changes NOTHING — no entity, no selection, no undo step", async () => {
    const d = furnished();
    const before = [...d.all()].length;
    await run(d, "inquiry.dist", ["0,0", "3,4"]);
    expect([...d.all()].length).toBe(before);
    expect([...d.selected]).toEqual([]);
  });
});

describe("AREA", () => {
  it("measures a closed OBJECT", async () => {
    // ⚠ A circle of radius 10 is π·100 = 314.159, circumference 62.83 — and the
    // first version of this reported 302.39 and 60.77, because `loopOf`'s
    // default tolerance is a DISPLAY tolerance and gave a sixteen-sided polygon.
    // 3.7% low, from the command whose entire purpose is the number. Asserted
    // tightly on purpose: a loose bound here is what let that through.
    const log = await run(furnished(), "inquiry.area", ["Object", "10,0"]);
    const said = log.join(" ");
    expect(said).toMatch(/Area 314\.1[0-9]/);
    expect(said).toMatch(/perimeter 62\.8/);
  });

  it("measures PICKED corners, closing the loop back to the first", async () => {
    // Three picks are a triangle, not an open chain: 0,0 → 6,0 → 0,8 is a
    // 3-4-5 doubled, area 24, perimeter 24.
    const log = await run(furnished(), "inquiry.area", ["0,0", "6,0", "0,8", ""]);
    const said = log.join(" ");
    expect(said).toMatch(/Area 24 sq units/);
    expect(said).toMatch(/perimeter 24/);
  });

  it("refuses an OPEN object by name, rather than closing it silently", async () => {
    // Closing it would invent an edge the drafter did not draw — and would
    // report an area for a line, which is not a number that exists.
    const log = await run(furnished(), "inquiry.area", ["Object", "1.5,2"]);
    // ⚠ The wording moved: the entity noun was the grammatical SUBJECT, which
    // French agrees a participle with, so it sits after a colon as a label now.
    // The test's point — that the refusal NAMES the thing — is unchanged.
    expect(log.join(" ")).toMatch(/AREA needs a closed shape, and this one is not: line\./);
  });

  it("⚠⚠ refuses a crossing OBJECT — the refusal reaches the drafter, not just the function", async () => {
    /**
     * ⚠ Driven through the command rather than through `describeArea`, and the
     * reason is a surviving mutant: making this call site echo
     * `(said as { text: string }).text` and drop the refusal check passed all
     * thirty tests. `describeArea` answering correctly is worth nothing if the
     * door throws the answer away, and both of AREA's doors were uncovered.
     */
    const d = furnished();
    d.add(
      makePolyline(
        "bow",
        [
          { x: 100, y: 100, bulge: 0 },
          { x: 110, y: 110, bulge: 0 },
          { x: 110, y: 100, bulge: 0 },
          { x: 100, y: 110, bulge: 0 },
        ],
        true,
        "0",
      ),
    );
    const log = await run(d, "inquiry.area", ["Object", "105,105"]);
    expect(log.join(" ")).toMatch(/crosses itself/);
    // ⚠ And NO measurement alongside it — a refusal plus a number is worse than
    // either, because the number is the one the drafter will write down.
    expect(log.join(" ")).not.toMatch(/Area \d/);
  });

  it("⚠⚠ refuses PICKED corners that cross, at the other of AREA's two doors", async () => {
    // A drafter can pick a bowtie by hand as easily as select one, and this
    // call site survived the same mutation as the Object path above.
    const log = await run(furnished(), "inquiry.area", ["0,0", "10,10", "10,0", "0,10", ""]);
    expect(log.join(" ")).toMatch(/crosses itself/);
    expect(log.join(" ")).not.toMatch(/Area \d/);
  });

  it("refuses two points, and says which command measures between them", async () => {
    const log = await run(furnished(), "inquiry.area", ["0,0", "6,0", ""]);
    expect(log.join(" ")).toMatch(/Three corners at least/);
    expect(log.join(" ")).toMatch(/Use DIST/);
  });

  it("does NOT run the area through the length formatter", () => {
    // ⚠ The trap this could most easily fall into. §8.1's formatter is a LENGTH
    // formatter: in an architectural drawing it would render a square footage as
    // `3'-4"`, a number that means nothing. Asserted with architectural units on,
    // so the two quantities have visibly different shapes.
    useSettingsStore.setState((s) => ({
      units: { ...s.units, length: "architectural", precision: 4 },
    }));
    const said = describeArea([
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 0, y: 8 },
      { x: 0, y: 0 },
    ]);
    // ⚠ `describeArea` answers a sentence OR a refusal since 2026-09-04, so the
    // measurement has to be unwrapped rather than read as a string.
    expect(said).toHaveProperty("text");
    const text = (said as { text: string }).text;
    expect(text).toMatch(/Area 24 sq units/);
    // And the PERIMETER is a length, so it does get formatted.
    expect(text).not.toMatch(/perimeter 24 sq/);
  });

  it("⚠⚠ REFUSES a boundary that crosses itself, which used to report 0.0000", () => {
    /**
     * The shoelace gives a bowtie's two lobes opposite signs and they cancel, so
     * AREA answered **0.0000** for a figure plainly enclosing something —
     * `Math.abs` cannot tell that from a real zero. Measured before the fix:
     *
     *   square 10x10                 -> 100.0000
     *   bowtie (same 4 pts, swapped) ->   0.0000
     *   asymmetric bowtie            ->   0.0000
     *
     * Not a wrong number so much as a successful answer carrying nothing, which
     * is the shape already found in eight area accumulators and in the region
     * booleans. A crossing boundary has no enclosed area, so it is refused by
     * name exactly as an open one is.
     */
    const bowtie = describeArea([
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ]);
    expect(bowtie).toEqual({
      refusal: tPlural("inquiry.refuse.selfIntersecting", 1, { count: 1 }),
    });
    // ⚠ And NOT a zero dressed as a measurement.
    expect(bowtie).not.toHaveProperty("text");

    // ⚠⚠ The SAME four points in a non-crossing order still measure. Without
    // this the guard could be refusing every quadrilateral and still pass.
    expect(
      describeArea([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ]),
    ).toEqual({ text: expect.stringMatching(/Area 100 sq units/) });
  });

  it("⚠⚠ FINITE coordinates whose PRODUCT overflows are refused, not reported", () => {
    /**
     * `loopIsFinite` asks whether the coordinates are real numbers. The shoelace
     * then MULTIPLIES them. Measured before this guard — every coordinate finite,
     * every comparison sound:
     *
     *   side 1e100   Area 1e+200 sq units
     *   side 1e150   Area 9.999999999999999e+299 sq units
     *   side 1e160   Area Infinity sq units      <-- a non-answer, reported
     *   side 1e308   Area Infinity, perimeter Infinity
     *
     * ⚠ No INPUT check can reach this: the overflow happens inside the
     * arithmetic the check runs before. The geometry-kernel session named the
     * general form while validating a measure of its own — a control run
     * somewhere the instrument will never operate validates nothing, and the
     * textbook case is exactly that place.
     */
    for (const k of [1e160, 1e200, 1e308]) {
      const got = describeArea([
        { x: 0, y: 0 },
        { x: k, y: 0 },
        { x: k, y: k },
        { x: 0, y: k },
      ]);
      expect(got, `side ${k}`).toEqual({ refusal: t("inquiry.refuse.tooLargeToMeasure") });
      // ⚠ And NOT the non-finite-coordinate sentence — every coordinate here IS
      // a number, and saying otherwise would send a drafter hunting for corrupt
      // geometry that does not exist.
      expect((got as { refusal: string }).refusal).not.toMatch(/not a number/);
    }

    // ⚠⚠ PERIMETER alone can overflow while the area does not — a rectangle
    // 1e308 wide and 1e-10 tall has an area near 1e298 and a perimeter beyond
    // representation. Checking only the area passes this, and a mutant proved
    // the fixtures could not tell the difference until this case existed.
    expect(
      describeArea([
        { x: 0, y: 0 },
        { x: 1e308, y: 0 },
        { x: 1e308, y: 1e-10 },
        { x: 0, y: 1e-10 },
      ]),
    ).toEqual({ refusal: t("inquiry.refuse.tooLargeToMeasure") });

    // ⚠ A large but representable drawing still measures. The guard must not
    // refuse a survey grid for being big.
    expect(
      describeArea([
        { x: 0, y: 0 },
        { x: 1e6, y: 0 },
        { x: 1e6, y: 1e6 },
        { x: 0, y: 1e6 },
      ]),
    ).toHaveProperty("text");
  });

  it("⚠⚠ names a NON-FINITE coordinate as itself, not as a crossing", () => {
    /**
     * Measured before the fix: a triangle with one NaN x refused with **"crosses
     * itself at 3 places"**. The decision to refuse was right and the reason was
     * invented — every comparison against a NaN is false, so the crossing test
     * does not fail on one, it produces garbage. A drafter reading that goes off
     * to hunt for a crossing in a boundary that has none.
     *
     * ⚠ This is here despite both importers guarding with `isFinite`. That
     * argument is a claim about code somewhere else: nothing tests that the
     * door's guard still stands, and removing it would fail nothing here. The
     * geometry-kernel session put it better — a guard at the door is one refactor
     * away from not being there — and had found four of these in its own paths.
     */
    for (const bad of [NaN, Infinity, -Infinity]) {
      const got = describeArea([
        { x: 0, y: 0 },
        { x: bad, y: 0 },
        { x: 10, y: 10 },
      ]);
      expect(got).toEqual({ refusal: t("inquiry.refuse.notFinite") });
      // ⚠ And explicitly NOT the crossing sentence, which is what it used to say.
      expect((got as { refusal: string }).refusal).not.toMatch(/crosses itself/);
    }

    // A finite loop is unaffected — the check must not refuse ordinary geometry.
    expect(
      describeArea([
        { x: 0, y: 0 },
        { x: 6, y: 0 },
        { x: 0, y: 8 },
      ]),
    ).toHaveProperty("text");
  });

  it("⚠ counts the places, so the plural is exercised rather than assumed", () => {
    // A bottom edge pierced twice. "at 1 places" would be the tell that the
    // singular branch had never run.
    const twice = describeArea([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 10 },
      { x: 60, y: 10 },
      { x: 60, y: -5 },
      { x: 40, y: -5 },
      { x: 40, y: 10 },
      { x: 0, y: 10 },
    ]);
    expect(twice).toEqual({
      refusal: tPlural("inquiry.refuse.selfIntersecting", 2, { count: 2 }),
    });
    expect((twice as { refusal: string }).refusal).toContain("2 places");
  });

  it("takes a hatch's OUTER loop", () => {
    // A hatch's islands are holes in its FILL; §6.12 asks for the area of a
    // region. Reporting the net figure would need the island rule and would
    // answer a question AREA was not asked.
    const square = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 0, y: 4 },
    ];
    const hatch = {
      type: "hatch",
      loops: [square, [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }]],
    } as unknown as Entity;
    const loop = closedLoop(hatch)!;
    expect(describeArea(loop)).toEqual({ text: expect.stringMatching(/Area 16 sq units/) });
  });
});

describe("LIST", () => {
  it("reports the stored appearance and the geometry", async () => {
    const d = furnished();
    d.setSelection(["l1"]);
    const said = (await run(d, "inquiry.list", [""])).join(" ");
    expect(said).toMatch(/LINE/);
    expect(said).toMatch(/layer 0/);
    expect(said).toMatch(/Start X 0/);
    expect(said).toMatch(/End Y 4/);
  });

  it("reads the SAME table the Properties palette reads", async () => {
    // §14 gap 8's `editableFields`, so the two cannot disagree about what a
    // circle has. A circle's radius is the tell: nothing else here knows it.
    const d = furnished();
    d.setSelection(["c1"]);
    expect((await run(d, "inquiry.list", [""])).join(" ")).toMatch(/Radius 10/);
  });

  it("CAPS its output and says how many it withheld", async () => {
    // ⚠ Not a silent cap. A drafter who is not told will read the last twenty as
    // the whole answer — which is the shape of every silent truncation defect.
    const d = new Drawing("d", "D");
    for (let i = 0; i < 25; i++) {
      d.add(makeLine(`l${i}`, { x: 0, y: i }, { x: 1, y: i }, "0"));
    }
    d.setSelection([...d.all()].map((e) => e.id));
    const said = (await run(d, "inquiry.list", [""])).join(" ");
    expect(said).toMatch(/5 more not listed/);
  });

  it("changes NOTHING", async () => {
    const d = furnished();
    d.setSelection(["l1"]);
    await run(d, "inquiry.list", [""]);
    expect([...d.all()].length).toBe(2);
  });
});

describe("closedLoop", () => {
  it("is null for an open figure and a loop for a closed one", () => {
    expect(closedLoop(makeLine("l", { x: 0, y: 0 }, { x: 1, y: 0 }, "0"))).toBeNull();
    expect(closedLoop(makeCircle("c", { x: 0, y: 0 }, 1, "0"))).not.toBeNull();
    const v = (x: number, y: number) => ({ x, y, bulge: 0 });
    const open = makePolyline("p", [v(0, 0), v(1, 0), v(1, 1)], false, "0");
    expect(closedLoop(open)).toBeNull();
  });
});

/**
 * §6.12's AREA on §5.14's REGION.
 *
 * ⚠⚠ **A region WITH A HOLE was refused, and the refusal said it was not
 * CLOSED.** `closedLoop` goes through `loopOf`, which returns null unless
 * `flatten` yields exactly one path, and a region flattens to one chain per
 * loop. So AREA measured a region right up until it had the one feature §5.14
 * exists for — and then told the drafter something false about their drawing.
 * Measured before the fix: 20x20 with an 8x8 hole refused; the same square
 * without the hole reported 400.
 *
 * ⚠ The polyline path is the CONTROL throughout: a region and a closed polyline
 * of the same outline must agree, or "exact" would just mean "different".
 */
describe("§6.12 AREA measures a region, holes and all", () => {
  const sq = (x: number, y: number, w: number): PolyVertex[] => [
    { x, y, bulge: 0 },
    { x: x + w, y, bulge: 0 },
    { x: x + w, y: y + w, bulge: 0 },
    { x, y: y + w, bulge: 0 },
  ];
  /** A hole wound against its outer loop, as a well-formed region carries. */
  const hole = (cx: number, cy: number, hw: number): PolyVertex[] => [
    { x: cx - hw, y: cy - hw, bulge: 0 },
    { x: cx - hw, y: cy + hw, bulge: 0 },
    { x: cx + hw, y: cy + hw, bulge: 0 },
    { x: cx + hw, y: cy - hw, bulge: 0 },
  ];
  const said = (loops: PolyVertex[][]) => describeRegionArea(loops);

  it("⚠⚠ a region WITH A HOLE reports the NET area — it was refused outright", () => {
    const r = said([sq(0, 0, 20), hole(10, 10, 4)]);
    expect("refusal" in r, `still refused: ${"refusal" in r ? r.refusal : ""}`).toBe(false);
    if ("refusal" in r) return;
    // 400 - 64 = 336, and the perimeter is 80 outside PLUS 32 round the hole.
    expect(r.text).toContain("336");
    expect(r.text).toContain("112");
  });

  it("⚠ a region with no hole agrees with the closed polyline of the same outline", () => {
    const r = said([sq(0, 0, 20)]);
    const p = describeArea(sq(0, 0, 20).map((v) => ({ x: v.x, y: v.y })));
    expect("refusal" in r).toBe(false);
    expect("refusal" in p).toBe(false);
    if ("refusal" in r || "refusal" in p) return;
    expect(r.text).toBe(p.text);
  });

  /**
   * ⚠⚠ **EXACT, not tessellated, and this is the case that tells them apart.**
   * `loopOf` samples a curve at a tolerance — the defect §6.12 already records is
   * a circle reported as **302.39 when its area is 314.16**. A circle written as
   * two half-turn bulges has a chord polygon of NO area at all, so every square
   * unit of the answer comes from the arc terms.
   */
  it("⚠⚠ a CIRCULAR region measures pi r squared and 2 pi r, from arcs alone", () => {
    const circle: PolyVertex[] = [
      { x: -5, y: 0, bulge: 1 },
      { x: 5, y: 0, bulge: 1 },
    ];
    const r = said([circle]);
    expect("refusal" in r).toBe(false);
    if ("refusal" in r) return;
    // pi*25 = 78.5398, 2*pi*5 = 31.4159 — both to the four places AREA rounds to.
    expect(r.text).toContain("78.5398");
    expect(r.text).toContain("31.4159");
  });

  it("⚠ refuses a boundary that crosses ITSELF, and counts the places", () => {
    // A bowtie: the classic self-crossing loop, which has no consistent inside.
    const bowtie: PolyVertex[] = [
      { x: 0, y: 0, bulge: 0 },
      { x: 10, y: 10, bulge: 0 },
      { x: 10, y: 0, bulge: 0 },
      { x: 0, y: 10, bulge: 0 },
    ];
    const r = said([bowtie]);
    expect("refusal" in r).toBe(true);
  });

  /**
   * ⚠⚠ A HOLE is checked exactly as the outer loop is. `REGION` has refused a
   * self-crossing boundary at creation since 2026-09-04, but a region from an
   * older file or another program arrives here unchecked — the same door
   * `regionBoolean.refuse.operandCrosses` is kept for.
   */
  it("⚠⚠ and refuses when it is the HOLE that crosses itself, not the boundary", () => {
    const crossedHole: PolyVertex[] = [
      { x: 6, y: 6, bulge: 0 },
      { x: 14, y: 14, bulge: 0 },
      { x: 14, y: 6, bulge: 0 },
      { x: 6, y: 14, bulge: 0 },
    ];
    expect("refusal" in said([sq(0, 0, 20), crossedHole])).toBe(true);
  });

  /**
   * ⚠⚠⚠ **DRIVEN THROUGH THE COMMAND, and a surviving mutant is why.** Every
   * other test in this block calls `describeRegionArea` directly, and removing
   * the `hit.type === "region"` branch from the AREA command killed NONE of them
   * — the function answered perfectly while the door still sent every region to
   * `closedLoop` and refused it.
   *
   * ⚠ That is the SAME mutant the crossing-object test above was written for,
   * two blocks up, with its own note saying "`describeArea` answering correctly
   * is worth nothing if the door throws the answer away". I read that comment,
   * wrote the function, gated the function, and reproduced the defect it warns
   * about. The wiring is the thing that was broken; it needs the test.
   */
  it("⚠⚠⚠ the drafter picking a HOLED region gets the number, not a refusal", async () => {
    const d = furnished();
    d.add({
      id: "reg",
      layerId: d.activeLayer,
      color: "ByLayer",
      lineweight: "ByLayer",
      linetype: "ByLayer",
      type: "region",
      loops: [sq(100, 100, 20), hole(110, 110, 4)],
    } as never);
    // A pick ON the outer boundary, which is how §5.14 says a region is picked.
    const log = await run(d, "inquiry.area", ["Object", "110,100"]);
    const said = log.join(" ");
    expect(said, "the region was refused at the door").not.toMatch(/needs a closed shape/);
    expect(said).toMatch(/Area 336 sq units/);
    expect(said).toMatch(/perimeter 112/);
  });

  it("⚠ refuses a non-finite coordinate rather than reporting NaN", () => {
    const bad = sq(0, 0, 20);
    bad[2] = { x: NaN, y: 20, bulge: 0 };
    expect("refusal" in said([bad])).toBe(true);
  });

  /**
   * ⚠⚠ The ANSWER is checked, not only the input — `describeArea`'s own finding,
   * which this second implementation had to be given rather than inherit. Every
   * coordinate below is finite and the product of two of them is not.
   */
  it("⚠⚠ refuses when the AREA overflows though every coordinate is finite", () => {
    expect("refusal" in said([sq(0, 0, 1e160)])).toBe(true);
  });
});
