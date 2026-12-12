import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  HATCH_SWATCH_H,
  HATCH_SWATCH_MAX_LINES,
  HATCH_SWATCH_SCALE,
  HATCH_SWATCH_W,
  HatchSwatch,
} from "./PropertiesBar";
import {
  STANDARD_PATTERNS,
  generateLines,
  patternByName,
  SWATCH_REFERENCE_SCALE,
  SWATCH_REFERENCE_SPACING,
  swatchScaleFor,
} from "../engine/hatch/pattern";
import type { HatchPattern, PatternLine } from "../engine/hatch/pattern";

/**
 * §11.6a's hatch swatch. The pattern list carries pictures because eight NAMES
 * cannot tell `ANSI31` from `ANSI37` — so the assertions here are about whether
 * the pictures actually differ, not about whether a component rendered.
 *
 * ⚠ `renderToStaticMarkup`, the instrument `snapDiagramAria.test.tsx`
 * established. Its limit is the cascade: it cannot see that `.uisel-label svg`
 * would crush this to 15x15, which is exactly how the linetype swatch shipped
 * wrong. **The inline-size test below is a tripwire against deletion only; the
 * real verification is the measured render.**
 */
const markup = (name: string) => renderToStaticMarkup(<HatchSwatch name={name} />);
const lines = (name: string) => (markup(name).match(/<line /g) ?? []).length;

describe("⛔ the hatch swatch draws a pattern a drafter can tell apart", () => {
  /** ⛔ PM's guard: the scale is only a number until this fails. */
  it("⛔ no shipped pattern TRUNCATES at the swatch scale", () => {
    const box = { minX: 0, minY: 0, maxX: HATCH_SWATCH_W, maxY: HATCH_SWATCH_H };
    for (const p of STANDARD_PATTERNS) {
      const { truncated } = generateLines(
        p,
        box,
        { scale: HATCH_SWATCH_SCALE, angle: 0, origin: { x: 0, y: 0 } },
        200,
      );
      expect(
        truncated,
        `${p.name} truncates at scale ${HATCH_SWATCH_SCALE} — the swatch would render BLANK, ` +
          "which is the honest fallback but means this pattern has no picture",
      ).toBe(false);
    }
  });

  it("⛔ SOLID is a filled block and carries no lines", () => {
    const m = markup("SOLID");
    expect(m, "SOLID lost its fill").toContain("<rect");
    expect(lines("SOLID"), "SOLID grew line families").toBe(0);
  });

  /**
   * ⛔⛔ The pair the whole feature exists for. `ANSI37` is `ANSI31`'s 45° family
   * PLUS a 135° one, so at one scale it must draw strictly more lines. **If these
   * two ever render the same count the column is back to being unreadable.**
   */
  it("⛔⛔ ANSI37 draws strictly more lines than ANSI31", () => {
    expect(lines("ANSI31"), "ANSI31 draws too little to read as a pattern").toBeGreaterThan(1);
    expect(lines("ANSI37"), "ANSI37 is indistinguishable from ANSI31").toBeGreaterThan(
      lines("ANSI31"),
    );
  });

  /**
   * ⛔⛔ **DOTS RENDERED BLANK AND THE TEST BELOW PASSED.** It counts `<line>`
   * ELEMENTS, and DOTS emits them — with a dash array of `[0, -3.175]`, a
   * ZERO-length dash that SVG paints as nothing unless the cap is round. **A
   * count of elements is a count of INTENT; ink is the outcome.**
   *
   * ⚠ The pattern table says so in as many words — *"the renderer's round cap
   * paints it as a dot"* — and `LinetypeSwatch` already did it. This is the
   * assertion that would have caught applying the lesson in one place and not
   * the other.
   */
  it("⛔⛔ sets a ROUND cap, which is the only thing that paints DOTS", () => {
    const dots = STANDARD_PATTERNS.find((p) => p.name === "DOTS");
    expect(
      dots?.lines.some((l) => l.dashes.includes(0)),
      "DOTS no longer has a zero-length dash, so this test guards nothing",
    ).toBe(true);
    expect(
      markup("DOTS"),
      "without a round cap SVG paints NOTHING for a zero-length dash and DOTS is blank",
    ).toContain('stroke-linecap="round"');
  });

  /**
   * ⛔⛔ **THIS COUNTED ELEMENTS AND PASSED WHILE A SWATCH WAS BLANK.** The check
   * below used to be `lines(name) > 1`, and `<line>` elements are EMITTED for a
   * pattern whose spacing is far larger than the swatch — they are generated,
   * then clipped entirely away. **A count of elements is a count of intent; ink
   * is the outcome**, which is the same repair the DOTS cap needed two tests up.
   *
   * ⚠ So this asks whether any generated line passes CLOSE ENOUGH to the box to
   * put ink in it: sample the swatch on a grid and require some sample to sit
   * within a pixel of some line. No renderer, and it is the property that matters.
   */
  const inks = (name: string) => {
    const p = patternByName(name);
    if (!p || !p.lines.length) return true; // SOLID and unresolved names fill
    const { lines: gen } = generateLines(
      p,
      { minX: 0, minY: 0, maxX: HATCH_SWATCH_W, maxY: HATCH_SWATCH_H },
      { scale: HATCH_SWATCH_SCALE, angle: 0, origin: { x: 0, y: 0 } },
      200,
    );
    for (let x = 0; x <= HATCH_SWATCH_W; x += 1) {
      for (let y = 0; y <= HATCH_SWATCH_H; y += 1) {
        for (const l of gen) {
          // Perpendicular distance from the sample to the infinite line.
          const d = Math.abs((x - l.from.x) * l.dir.y - (y - l.from.y) * l.dir.x);
          if (d <= 1) return true;
        }
      }
    }
    return false;
  };

  it("⛔ every line pattern puts INK in the swatch, not just line elements", () => {
    const blank = STANDARD_PATTERNS.filter((p) => p.lines.length && !inks(p.name)).map((p) => p.name);
    expect(
      blank,
      "these render as an EMPTY swatch at the fixed scale — their spacing is far " +
        "larger than the box, so the lines are generated and clipped away. A " +
        "section hatch is ~3 units and an elevation pattern is ~400; one fixed " +
        "scale cannot show both",
    ).toEqual([]);
  });

  /** ⚠ §7.2: a name Draft cannot resolve draws SOLID rather than throwing. */
  it("⚠ an unknown pattern draws solid rather than throwing", () => {
    expect(patternByName("NoSuchPattern"), "the fixture names a REAL pattern").toBeUndefined();
    expect(markup("NoSuchPattern")).toContain("<rect");
  });

  /**
   * ⛔ TRIPWIRE, labelled as one: it catches the inline size being DELETED. It
   * cannot see `.uisel-label svg`, which is how the linetype swatch rendered
   * 15 px wide for a release with a green markup test beside it.
   */
  it("⛔ tripwire: the swatch carries its size INLINE", () => {
    const style = /style="([^"]*)"/.exec(markup("ANSI31"))?.[1] ?? "";
    expect(style, "without an inline width `.uisel-label svg` crushes this to 15px").toContain(
      `width:${HATCH_SWATCH_W}px`,
    );
    expect(style).toContain(`height:${HATCH_SWATCH_H}px`);
  });
});

/**
 * ⛔⛔ **THE SWATCH DREW A CORNER OF ONE CELL AND CALLED IT A PATTERN.**
 * Measured 2026-09-10 against `CMU_SOLIDER_STACKED_C` at the shipped fixed
 * `HATCH_SWATCH_SCALE = 3`: of its four families, three put exactly ONE line in
 * the 46x16 box and the fourth put none —
 *
 * ```
 *   family 0  angle  90  step 1219.2px   (0.0,0.0)  <-- the box's LEFT edge
 *   family 1  angle  90  step 1219.2px   (28.6,0.0)
 *   family 2  angle 180  step  609.6px   (0.0,0.0)  <-- the box's TOP edge
 *   family 3  angle 180  step  609.6px   nothing in the box
 * ```
 *
 * — so the picker painted an L-shaped corner, two of whose strokes are the box's
 * own half-clipped edges, where blockwork was meant to be.
 *
 * ⚠⚠ **The ink test above passes on that**, and its own failure message already
 * describes this defect (*"one fixed scale cannot show both"*) — a message
 * written about something the assertion cannot see. Ink proves a pattern is not
 * BLANK. Only asking whether every FAMILY reaches the box separates a pattern
 * from a fragment of one, and a fragment is the more dangerous failure because
 * it looks deliberate.
 *
 * ⚠ Three earlier versions of this file counted `<line>` ELEMENTS, which
 * `generateLines` emits whether or not they land anywhere near the box.
 */
/**
 * ⛔⛔ **THE CALL SITE IS NOW WIRED — this note used to say the opposite, and
 * saying so was correct until 2026-09-11.** It read: *"green here does not mean
 * the picker is fixed… the swatch's own render still passes the fixed
 * `HATCH_SWATCH_SCALE`, because the call site is in `PropertiesBar.tsx` and
 * belongs to another session."* That session has made the one-line change, and
 * `HatchSwatch` now passes `swatchScaleFor(pattern)`.
 *
 * ⚠⚠ **A stated limit is a CLAIM, and it goes stale the moment somebody acts on
 * it.** Left as written, this block would have gone on telling readers the
 * picker was broken after it was fixed — which is the same failure as the
 * swatch itself, a true-looking thing that stopped being true.
 *
 * ⚠ The observation it was making still stands and is why the block below
 * exists: **a correct function nobody invokes is indistinguishable from a
 * missing feature, and both leave the suite green.** Everything in this file
 * above `⛔ the RENDER is wired` tests the derivation alone; a derivation's own
 * suite structurally cannot see whether anybody calls it. **That is what the
 * wiring block is for.**
 */
describe("⛔⛔ every family of a pattern reaches the swatch, not just some", () => {
  const box = { minX: 0, minY: 0, maxX: HATCH_SWATCH_W, maxY: HATCH_SWATCH_H };
  const CORNERS = [
    [box.minX, box.minY],
    [box.maxX, box.minY],
    [box.minX, box.maxY],
    [box.maxX, box.maxY],
  ] as const;

  /**
   * Whether any line of `fam` crosses the box at `scale`.
   *
   * ⚠ Exact rather than sampled: the swatch draws each family member as an
   * infinite line clipped to the box, and an infinite line meets a convex box
   * iff the box's corners do not all fall on one side of it. Sampling along the
   * line is what makes a near-miss read as a hit.
   */
  const reaches = (_p: HatchPattern, fam: PatternLine, scale: number): boolean => {
    const { lines } = generateLines(
      { lines: [fam] },
      box,
      { scale, angle: 0, origin: { x: 0, y: 0 } },
      200,
    );
    return lines.some((l) => {
      const side = CORNERS.map(
        ([x, y]) => (x - l.from.x) * l.dir.y - (y - l.from.y) * l.dir.x,
      );
      return side.some((s) => s >= 0) && side.some((s) => s <= 0);
    });
  };

  const missing = (scale: (p: HatchPattern) => number): string[] =>
    STANDARD_PATTERNS.flatMap((p) =>
      p.lines
        .map((fam, i) => (reaches(p, fam, scale(p)) ? null : `${p.name}[family ${i}]`))
        .filter((s): s is string => s !== null),
    );

  it("⛔ under each pattern's OWN swatch scale, every family crosses the box", () => {
    expect(
      missing(swatchScaleFor),
      "these families are generated and then clipped entirely away — the swatch " +
        "shows a crop of one cell, which reads as a different pattern rather than " +
        "as a missing one",
    ).toEqual([]);
  });

  /**
   * ⛔ **THE POSITIVE CONTROL, and the reason the test above is not vacuous.**
   * Were `swatchScaleFor` to return the old constant, this is the defect that
   * comes back. If this ever goes GREEN, the fixed scale has stopped being
   * wrong — delete the derivation, do not delete this test.
   *
   * ⚠⚠ **It said `family 3` until CMU's angles were corrected, and the index
   * moving is not drift.** The pattern had the source hatch's own 90-degree
   * rotation baked into it; un-rotating it to library form made the stranded
   * family the second 0-degree one (origin y 9.525, which is 28.575px at the
   * fixed scale, outside a 16px box) instead of the second 90-degree one.
   * **One family is still stranded, which is the fact being pinned** — the
   * index is how it is named, not what it means. ⚠ This assertion failing with
   * a DIFFERENT family named is a change to the pattern; failing with an EMPTY
   * list is news about the fix.
   */
  it("⛔ pinned: at the old FIXED scale, CMU's fourth family reached nothing", () => {
    expect(
      missing(() => HATCH_SWATCH_SCALE),
      "the fixed swatch scale no longer strands any family — swatchScaleFor may " +
        "be unnecessary, which is news about the fix and not about this test",
    ).toEqual(["CMU_SOLIDER_STACKED_C[family 1]"]);
  });

  /**
   * ⛔⛔ **THIS TEST EXISTS BECAUSE A MUTANT SURVIVED.** `Math.max` ->
   * `Math.min` inside `swatchScaleFor` passed all eleven assertions above:
   * `CMU_SOLIDER_STACKED_C`'s families span only 2x (406.4 and 203.2), and a
   * 46x16 box has enough slack that either rule keeps all four in view.
   *
   * ⚠⚠ So the docblock's stated reason for taking the widest — *"scaling to
   * the narrowest would push the wide family off the box entirely"* — was a
   * **claim no shipped pattern could demonstrate**, written in the same hour as
   * the code. The fixture below demonstrates it, and it is a fixture rather
   * than a shipped pattern precisely because the shipped table cannot.
   *
   * ⚠ The offset is what stranding needs, not the spacing alone: CMU's families
   * 0 and 2 survived the fixed scale only because their origin is 0, which puts
   * a line on the box's own edge. Family 3's origin of 9.525 is what put it out
   * of reach. This fixture copies that shape deliberately.
   */
  it("⛔ scales to the WIDEST family; the narrowest strands the wide one", () => {
    const fam = (deltaY: number, y: number): PatternLine => ({
      angle: 0,
      origin: { x: 0, y },
      deltaX: 0,
      deltaY,
      dashes: [],
    });
    const probe: HatchPattern = {
      name: "PROBE",
      description: patternByName("ANSI31")!.description,
      lines: [fam(3.175, 0), fam(406.4, 9.525)],
    };
    const broad = probe.lines[1]!;
    const narrowestRule = SWATCH_REFERENCE_SCALE * (SWATCH_REFERENCE_SPACING / 3.175);

    expect(
      reaches(probe, broad, narrowestRule),
      "the fixture does not reproduce stranding, so it proves nothing about the rule",
    ).toBe(false);
    expect(
      reaches(probe, broad, swatchScaleFor(probe)),
      "scaling to the widest family still leaves that family off the box",
    ).toBe(true);
  });

  /**
   * ⛔⛔ **THE RULE HAS A CEILING, AND THIS IS WHERE IT IS.** Written as a
   * no-harm assertion — *"bringing the widest family into view does not push
   * the tightest out"* — and it **failed**, on the 128x fixture above.
   *
   * At the widest family's scale the 3.175 family steps 0.074px, so it wants
   * ~654 lines across the box and `generateLines` stops at `maxLines`. ⚠⚠ **The
   * 200 it returns are all outside the box**: the loop is indexed from
   * `first`, the far edge, so truncation does not thin the family evenly — it
   * returns one edge of it and drops everything the box could see.
   *
   * ⚠ That makes truncation worse than a count suggests. A truncated family is
   * not "most of a pattern"; it can be none of it. The shipped table is nowhere
   * near this — its widest span is CMU's 2x — but **the ~31 patterns queued
   * behind this are not vetted for it**, so this test is the thing that will
   * say so, and `swatchScaleFor` is not a licence to add a pattern spanning
   * two orders of magnitude within one fill.
   */
  it("⛔ records the ceiling: a 128x family span cannot be shown, and fails EMPTY", () => {
    const fam = (deltaY: number, y: number): PatternLine => ({
      angle: 0,
      origin: { x: 0, y },
      deltaX: 0,
      deltaY,
      dashes: [],
    });
    const probe: HatchPattern = {
      name: "PROBE",
      description: patternByName("ANSI31")!.description,
      lines: [fam(3.175, 0), fam(406.4, 9.525)],
    };
    const { truncated } = generateLines(
      { ...probe, lines: [probe.lines[0]!] },
      box,
      { scale: swatchScaleFor(probe), angle: 0, origin: { x: 0, y: 0 } },
      200,
    );
    expect(truncated, "the fixture no longer truncates, so it records nothing").toBe(true);
    expect(
      reaches(probe, probe.lines[0]!, swatchScaleFor(probe)),
      "truncation now returns lines the box can SEE — `generateLines` has started " +
        "indexing from the region rather than from the far edge, which makes this " +
        "limit milder than recorded. Re-measure before trusting the note above",
    ).toBe(false);
  });

  /**
   * ⛔ The shipped guard ran at the FIXED scale only. `swatchScaleFor` changes
   * the number every pattern is generated at, so it moves this guard's subject:
   * a pattern safe at 3 is not thereby safe at 0.023.
   */
  it("⛔ no shipped pattern truncates at its OWN swatch scale either", () => {
    for (const p of STANDARD_PATTERNS) {
      const { truncated } = generateLines(
        p,
        box,
        { scale: swatchScaleFor(p), angle: 0, origin: { x: 0, y: 0 } },
        200,
      );
      expect(
        truncated,
        `${p.name} truncates at its derived scale ${swatchScaleFor(p)} — and a ` +
          "truncated family renders as NOTHING, not as a sparse version of itself",
      ).toBe(false);
    }
  });

  /** ⚠ The target is derived from ANSI31, so ANSI31 must be left exactly alone. */
  it("⚠ leaves the 3.175 patterns at the scale driving already validated", () => {
    expect(swatchScaleFor(patternByName("ANSI31")!)).toBe(HATCH_SWATCH_SCALE);
    expect(swatchScaleFor(patternByName("NET")!)).toBe(HATCH_SWATCH_SCALE);
  });

  /**
   * ⛔⛔ **WHOLE IS NOT THE SAME AS DISTINGUISHABLE**, and every check above
   * only proves whole. -48's question, which neither of us had guarded: **can
   * two patterns render to the SAME picture at their own derived scales?** A
   * complete picture of the wrong pattern passes the family-reach test, the ink
   * test and the truncation test. In a picker the drafter's question is *"which
   * of these is ANSI31"*, not *"is this one whole"*.
   *
   * ⚠ Deliberately an EXACT fingerprint and not a similarity threshold. A
   * threshold is a decision not to see, and I would be inventing both the metric
   * and the cutoff. This catches the mistake that can actually be made — a
   * pattern added under a new name that renders as one already in the table,
   * which is precisely the risk in a bulk import.
   *
   * ⚠⚠ **Near-identity is therefore NOT guarded, and here is the measurement
   * instead of a guess.**
   *
   * ⛔⛔ **THE FIGURES BELOW WERE TAKEN ON 2026-09-11 AND NOTHING RE-TAKES THEM.
   * If any pair is near 0.5, RE-MEASURE — do not read these numbers.** They
   * describe the nine patterns that existed that day; drive expects to add
   * about thirty more, and each one changes the closest pair without changing
   * a character here. **A measured absence decays silently, and its expiry
   * warning has to be read before the numbers are, not after** — this note sat
   * under the table until the table's author pointed out that anyone skimming
   * reads four figures and stops.
   *
   * Rasterised at 2x into the 46x16 box, symmetric difference over the smaller
   * ink set, all 21 pairs (DOTS excluded — its round-cap dots have no area a
   * point sampler can see):
   *
   * ```
   *   CMU_SOLIDER_STACKED_C  NET       0.786   <- closest pair
   *   ANSI31                 ANSI37    0.892   (ANSI31's ink is a strict SUBSET)
   *   ANSI32                 ANSI37    0.959
   *   ANSI31                 ANSI32    0.970
   *   ...  everything else >= 1.066
   * ```
   *
   * CMU and NET are the closest because at CMU's derived scale both are plain
   * grids — but CMU's horizontal step is 4.76px against its 9.52px vertical,
   * where NET is square, so the difference is visible and structural.
   */
  it("⛔ no two patterns render the SAME picture at their own derived scales", () => {
    /**
     * A family's rendered identity: angle mod 180 (a line has no direction), its
     * spacing, where it sits between neighbours, its dash phase, and its
     * PER-LINE SHIFT. Two families with equal fingerprints draw the same
     * infinite line set.
     *
     * ⛔⛔ **`deltaX` joined on 2026-09-11, and its absence was a FALSE-POSITIVE
     * hole rather than a missed duplicate.** `generateLines` reads it —
     * `const shift = fam.deltaX * scale` — so two families alike in every other
     * field but staggered differently draw different pictures. Measured: one
     * family dashed `[6.35, -6.35]` at `deltaX: 0` starts its lines at x = 0.000
     * for every row; the same family at `deltaX: 6.35`, half a dash period,
     * starts them at −38.100, −19.050, 0.000, 19.050. **Plainly different
     * pictures, and identical fingerprints** — so a future staggered-bond
     * pattern would have been reported as a duplicate of its aligned sibling,
     * and the failure would have been read as a fault in the new pattern.
     *
     * ⚠ Wrapped by the dash period, which is what makes it agree with the
     * measurement that started all this: CMU's `deltaX` is EXACTLY one dash
     * period in all four families, so it wraps to zero and fingerprints the same
     * as `deltaX: 0` — which is precisely why CMU renders identically to an
     * unshifted pattern. **The wrap is not a tolerance; it is the period.**
     */
    const fingerprint = (p: HatchPattern): string => {
      const s = swatchScaleFor(p);
      return p.lines
        .map((f) => {
          const a = (((f.angle % 180) + 180) % 180) * (Math.PI / 180);
          const step = Math.abs(f.deltaY) * s;
          const bx = f.origin.x * s;
          const by = f.origin.y * s;
          const perp = -Math.sin(a) * bx + Math.cos(a) * by;
          const period = f.dashes.reduce((t, d) => t + Math.abs(d), 0) * s;
          const along = Math.cos(a) * bx + Math.sin(a) * by;
          const wrap = (v: number, m: number) => (m > 1e-9 ? ((v % m) + m) % m : 0);
          return [
            (a * 180) / Math.PI,
            step,
            wrap(perp, step),
            wrap(along, period),
            wrap(f.deltaX * s, period),
            f.dashes.map((d) => Math.abs(d) * s).join("/"),
          ]
            .map((v) => (typeof v === "number" ? v.toFixed(6) : v))
            .join(":");
        })
        .sort()
        .join(" | ");
    };

    const byPicture = new Map<string, string[]>();
    for (const p of STANDARD_PATTERNS) {
      if (!p.lines.length) continue; // SOLID is a fill, not a line set
      const k = fingerprint(p);
      byPicture.set(k, [...(byPicture.get(k) ?? []), p.name]);
    }
    expect(
      [...byPicture.values()].filter((names) => names.length > 1),
      "these patterns draw the SAME lines at their own swatch scales, so the " +
        "picker shows one picture under two names and a drafter cannot choose " +
        "between them. ⚠ Being distinct in the TABLE is not the test — the " +
        "derived scale can collapse a difference that the raw deltas carry",
    ).toEqual([]);

    /**
     * ⛔⛔ **THE HOLE `deltaX` CLOSED, pinned so it cannot reopen.** Both
     * directions, because a fingerprint field is only as good as what it
     * refuses: a stagger that CHANGES the picture must change the fingerprint,
     * and a stagger of one whole dash period — which renders identically — must
     * NOT. The second half is what stops the fix from being a blunt "add the
     * field" that reports CMU as different from itself.
     */
    const dashed = (deltaX: number): HatchPattern => ({
      name: `PROBE_${deltaX}`,
      description: { kind: "key", key: "hatch.pattern.ansi31" },
      lines: [{ angle: 0, origin: { x: 0, y: 0 }, deltaX, deltaY: 3.175, dashes: [6.35, -6.35] }],
    });

    expect(
      fingerprint(dashed(6.35)),
      "a stagger of HALF a dash period draws a visibly different picture — " +
        "measured, its lines start at -38.100, -19.050, 0.000, 19.050 against a " +
        "flat 0.000 — and must not fingerprint as its aligned sibling",
    ).not.toBe(fingerprint(dashed(0)));

    expect(
      fingerprint(dashed(12.7)),
      "a stagger of ONE WHOLE dash period returns each line to where it started, " +
        "so it renders identically and must fingerprint identically. This is why " +
        "CMU draws as though deltaX were zero, and the wrap is the period rather " +
        "than a tolerance",
    ).toBe(fingerprint(dashed(0)));
  });

  /** ⚠ SOLID has no families; a scale for it is meaningless, not zero. */
  it("⚠ gives SOLID a usable scale rather than dividing by nothing", () => {
    expect(swatchScaleFor(patternByName("SOLID")!)).toBe(1);
  });
});

/**
 * ⛔⛔ **THE WIRING — the assertion the derivation's own tests cannot make.**
 *
 * Everything above asks whether `swatchScaleFor` computes a good scale. This
 * asks whether the swatch USES it, by going through `HatchSwatch` and comparing
 * its rendered output against a scale computed here. **It fails if the call site
 * reverts to a constant**, which is exactly how a correct derivation and a
 * broken picker coexisted with a green suite.
 *
 * ⚠ Counting `<line>` ELEMENTS is the wrong instrument for *"does every family
 * reach the box"* — the note above says so, and it is right. It is the correct
 * instrument for *"which scale was passed"*, because scale 3 and scale 0.0234
 * emit wildly different counts. **A weak measure of the right question beats a
 * strong measure of the wrong one.**
 */
describe("⛔ the RENDER is wired to the per-pattern scale", () => {
  const box = { minX: 0, minY: 0, maxX: HATCH_SWATCH_W, maxY: HATCH_SWATCH_H };
  const drawnAt = (p: HatchPattern, scale: number) =>
    generateLines(p, box, { scale, angle: 0, origin: { x: 0, y: 0 } }, HATCH_SWATCH_MAX_LINES).lines
      .length;

  it("⛔ every pattern's swatch renders its DERIVED count, not the fixed one", () => {
    for (const p of STANDARD_PATTERNS) {
      expect(
        lines(p.name),
        `${p.name}'s render does not match swatchScaleFor — has the call site gone ` +
          "back to a constant?",
      ).toBe(drawnAt(p, swatchScaleFor(p)));
    }
  });

  /**
   * ⛔ **Vacuity: the test above passes trivially if the two scales agree.** They
   * agree for the five 3.175 patterns by construction, so at least one shipped
   * pattern must be somewhere the wiring is observable at all.
   */
  it("⛔ at least one shipped pattern RENDERS DIFFERENTLY than it did", () => {
    const moved = STANDARD_PATTERNS.filter(
      (p) => drawnAt(p, swatchScaleFor(p)) !== drawnAt(p, HATCH_SWATCH_SCALE),
    );
    expect(
      moved.map((p) => p.name),
      "no pattern renders differently under the derivation, so the test above is " +
        "vacuous and this wiring proves nothing",
    ).not.toEqual([]);
  });
});
