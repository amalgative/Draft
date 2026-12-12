import type { StringKey } from "../../i18n/catalog";
import { unitScaleFactor, type BaseUnit } from "../units/units";
import type { Bounds } from "../viewport/camera";
import type { Point } from "../geometry/vec";

/**
 * Hatch patterns (spec.md §7.6).
 *
 * A pattern is a set of infinite line FAMILIES, in the conventional `.pat` form: each
 * family has an angle, an origin, a step between successive lines, and an
 * optional dash array. Keeping that form is what makes `.pat` import a parser
 * rather than a translation (§0.1 keeps `.lin`/`.pat` import as a requirement).
 *
 *   angle, x-origin, y-origin, delta-x, delta-y [, dash lengths…]
 *
 * `deltaY` is the perpendicular spacing between the lines of a family. `deltaX`
 * shifts each successive line ALONG its own direction, which is what makes
 * staggered patterns like brickwork possible at all.
 */
export interface PatternLine {
  /** Degrees, CCW from east. */
  angle: number;
  origin: Point;
  /** Shift along the line direction, per successive line. */
  deltaX: number;
  /** Perpendicular spacing between successive lines. Must be non-zero. */
  deltaY: number;
  /** Positive = dash, negative = gap, empty = continuous. */
  dashes: number[];
}

/**
 * A pattern definition a FILE supplied, carried by the drawing that uses it.
 *
 * ⛔⛔ **A SEPARATE TYPE FROM `HatchPattern`, AND THE REASON IS UNITS.** The
 * shipped library is authored in **millimetres** — `ANSI31`'s `3.175` is 1/8"
 * expressed in mm — while these numbers are in the **drawing's own units**,
 * because that is what the file they came from stated them in. Making the two
 * one type makes *"which unit is this in"* unanswerable from the type, and
 * mixing them is precisely the mechanism that produced the 25.4x recorded in
 * `patternUnits.test.ts`. Named by -56, whose argument this is.
 *
 * ⚠ So these need NO unit conversion at render and the library does. Two unit
 * spaces, two types, and a third — a `.pat` file, whose unit nothing states —
 * which is why `parsePat` returns its own alias rather than this.
 *
 * ⚠⚠ **The description is the author's prose and cannot be a catalogue key.**
 * There is nothing to translate it into and nobody to translate it, so it is
 * returned verbatim wherever it is shown.
 */
export interface DrawingPattern {
  readonly name: string;
  /** The author's own text. May be empty. Untranslatable by construction. */
  readonly description: string;
  /** In the DRAWING's units, not this module's millimetres. */
  readonly lines: PatternLine[];
}

/**
 * How a pattern describes itself: a catalogue key, or text a file supplied.
 *
 * ⚠ The `kind` tag rather than optional fields, so there is no third state. See
 * `HatchPattern.description`.
 */
export type PatternDescription =
  | { readonly kind: "key"; readonly key: StringKey }
  | { readonly kind: "text"; readonly text: string };

export interface HatchPattern {
  readonly name: string;
  /**
   * ⚠⚠ **A KEY for a shipped pattern, the AUTHOR'S TEXT for an imported one.**
   * A key was the whole story while the table was ours: the description is
   * drafter-facing prose, so it belongs to the catalogue, and *"a literal here
   * is English in every language"*. That argument still holds for the nine
   * below and it does not reach a pattern out of someone's `office.pat` —
   * **there is no key for that prose and there never can be**, nothing to
   * translate it into and nobody to translate it.
   *
   * ⛔ **A DISCRIMINATED UNION so that "describes itself with nothing" cannot be
   * written down.** Two optional fields would allow it, and it would surface as
   * a blank row in the pattern table — an emptiness that typechecks, which this
   * project has shipped more than once. Read it with `patternDescription`.
   *
   * ⚠ The NAME beside it stays canonical: `ANSI31` is what a drafter TYPES at
   * the PATTERN prompt, and `hatchEditCommand` validates against it.
   */
  readonly description: PatternDescription;
  /** A solid fill has no line families — it is a filled region, not a family. */
  readonly lines: PatternLine[];
}

const line = (
  angle: number,
  origin: Point,
  deltaX: number,
  deltaY: number,
  dashes: number[] = [],
): PatternLine => ({ angle, origin, deltaX, deltaY, dashes });

/**
 * The shipped patterns.
 *
 * A deliberately small set covering what a drawing actually needs on day one:
 * the two ANSI hatches every section uses, a crosshatch, a dot fill and SOLID.
 * The rest is a `.pat` import away, which is the point of keeping the format.
 */
export const STANDARD_PATTERNS: HatchPattern[] = [
  { name: "SOLID", description: { kind: "key", key: "hatch.pattern.solid" }, lines: [] },
  {
    name: "ANSI31",
    description: { kind: "key", key: "hatch.pattern.ansi31" },
    lines: [line(45, { x: 0, y: 0 }, 0, 3.175)],
  },
  {
    name: "ANSI32",
    description: { kind: "key", key: "hatch.pattern.ansi32" },
    lines: [line(45, { x: 0, y: 0 }, 0, 9.525), line(45, { x: 4.49, y: 0 }, 0, 9.525)],
  },
  {
    name: "ANSI37",
    description: { kind: "key", key: "hatch.pattern.ansi37" },
    lines: [line(45, { x: 0, y: 0 }, 0, 3.175), line(135, { x: 0, y: 0 }, 0, 3.175)],
  },
  {
    name: "NET",
    description: { kind: "key", key: "hatch.pattern.net" },
    lines: [line(0, { x: 0, y: 0 }, 0, 3.175), line(90, { x: 0, y: 0 }, 0, 3.175)],
  },
  {
    name: "DOTS",
    description: { kind: "key", key: "hatch.pattern.dots" },
    // A dash of zero length with a gap after it: the renderer's round cap paints
    // it as a dot, the same trick the DOT linetype uses (spec.md §7.2).
    /**
     * ⛔⛔ **THIS WAS `0, 3.175, [0, -3.175]` — TWICE THE REAL SPACING, WITH THE
     * STAGGER MISSING — until 2026-09-19**, and it was one of the six that
     * shipped before anyone had a corpus to check them against.
     *
     * `dxfHatchPattern.test.ts` had pinned the factor of two as UNRESOLVED,
     * saying neither side could be shown wrong without `acad.pat`, *"which is
     * not on this machine"*. **It named a file where it needed a VALUE**, and
     * the value was reachable two ways:
     *
     * - **ezdxf 1.4.4** ships the reference application's own table.
     *   `ezdxf.tools.pattern.load()` gives `DOTS` as
     *   `[0.0, (0,0), (0.79375, 1.5875), [0.0, -1.5875]]` in the ISO table, and
     *   the imperial one is the same numbers over 25.4.
     * - **A real drawing.** The four `DOTS` hatches in `6200-004 GUEST
     *   ROOM.dxf` carry their definition lines at group 41 = 2.0; divided by that
     *   scale and put in millimetres they are `deltaX 0.79375`, `deltaY 1.5875`,
     *   dash `[0, -1.5875]` — identical to ezdxf's, to every digit.
     *
     * Two independent sources agreeing against Draft, so the disagreement was
     * never symmetric: the table was wrong and the drawing was right.
     *
     * ⚠⚠ **The `deltaX` is not decoration — it is what makes DOTS a lattice.**
     * It is half a dash period (0.79375 against 1.5875), so every other row of
     * dots falls between the dots of the row before it. `CMU_SOLIDER_STACKED_C`
     * is the only other pattern with a non-zero `deltaX` and its own note
     * records that it is exactly ONE period, so it renders identically to zero:
     * **this is the first entry whose `deltaX` changes the picture.**
     */
    lines: [line(0, { x: 0, y: 0 }, 0.79375, 1.5875, [0, -1.5875])],
  },
  /**
   * ⚠⚠ **STEEL AND PLASTI ARE 199 OF THE 219 HATCHES THAT PRINTED AS A SOLID
   * BLACK BLOB** — `STEEL` 183 and `PLASTI` 16 across the five real drawings,
   * `Amalagtive_template.dxf` included, so every drawing started from it inherited it.
   * An unknown pattern name falls through to a solid fill (`hatchRenderer.ts`,
   * `plotGeometry.ts`), which is the better of the two wrong answers and was
   * still wrong on 66.6% of the corpus's hatches.
   *
   * ## ⚠⚠ WHERE THESE NUMBERS COME FROM, because it is not `acad.pat`
   *
   * **There is no `acad.pat` on this machine** — searched for. These are derived
   * from **the real DXFs**, where the reference application wrote the pattern
   * definition lines into each HATCH record (groups 53, 43/44, 45/46), then divided
   * by the hatch's own scale (group 41).
   *
   * ⚠⚠ **DXF's 45/46 offset is in WORLD coordinates; `acad.pat` and this file
   * use the LINE's own frame**, so the transform is a rotation by −angle. **It
   * reproduces ANSI31 above EXACTLY**: `(−0.0883883, +0.0883883)` at 45°
   * rotates to `(0, 0.125")` = `(0, 3.175)`. That is the one validation the
   * transform has, and it is a check against a pattern that already shipped
   * rather than against itself.
   *
   * ⚠ **STEEL shares ANSI31's 45°**, so the validated rotation is the one it
   * needs; **PLASTI is at 0°, where the transform is the identity.** STEEL's
   * figures agree across two independent drawings; all eight PLASTI hatches
   * agree on a single signature. Inches × 25.4.
   */
  {
    name: "STEEL",
    // ⚠ NOT `hatch.pattern.ansi32`, which already reads "Steel". Two patterns
    // described by one word are indistinguishable in the one place a drafter
    // chooses between them; `acad.pat`'s own name settles it.
    description: { kind: "key", key: "hatch.pattern.steel" },
    // Two 45° families, the second offset so the lines fall between the first's.
    lines: [line(45, { x: 0, y: 0 }, 0, 3.175), line(45, { x: 0, y: 1.5875 }, 0, 3.175)],
  },
  {
    name: "PLASTI",
    description: { kind: "key", key: "hatch.pattern.plasti" },
    // ⚠ Four horizontal families in an uneven band — 0, 0.03125", 0.0625" and
    // 0.15625" — which is what makes it read as banded rather than as a grid.
    lines: [
      line(0, { x: 0, y: 0 }, 0, 6.35),
      line(0, { x: 0, y: 0.79375 }, 0, 6.35),
      line(0, { x: 0, y: 1.5875 }, 0, 6.35),
      line(0, { x: 0, y: 3.96875 }, 0, 6.35),
    ],
  },
  /**
   * ⚠⚠ **THE ONE PATTERN THE REAL DRAWINGS USE THAT DRAFT DID NOT HAVE.** Parsed
   * every HATCH in all twelve DXFs under `Test files/CAD/`: the names are `STEEL`
   * 105, `ANSI37` 29, `SOLID` 14, `PLASTI` 8, `DOTS` 4, `ANSI31` 4 — every one of
   * which already shipped — and this, once, in `6200-004 GUEST ROOM.dxf`.
   *
   * ⚠⚠ **RE-TAKEN 2026-09-11 and the names are confirmed exactly** — by two
   * independent counters, against the files rather than against this comment.
   * Seven distinct names, 165 hatches, **none that Draft cannot draw.**
   *
   * ⚠ But "all twelve DXFs" overstates the evidence and should be read with
   * this: **nine of the twelve are `gen-*.dxf` generated fixtures and contain
   * ZERO hatches.** The entire hatch corpus is three real drawings —
   * `6200-004 GUEST ROOM` 135, `basement_v1` 19, `Amalagtive_template` 11. The
   * sentence is true of what was parsed and misleading about what was learned,
   * which is the more expensive kind of true.
   *
   * ⚠ Note also that `Test files/` is a SIBLING of the checkout
   * (`/var/home/me/Dev/Test files/CAD/`), not a directory inside it. Looking
   * for it repo-relative finds nothing and reads as a deleted corpus.
   *
   * ⚠ **The misspelling is CANONICAL and must stay.** "SOLIDER" is "SOLDIER"
   * mistyped by whoever authored the pattern, and the importer matches by NAME:
   * correcting it here would stop it matching the file it came from.
   *
   * ⛔⛔ **THIS SAID "the description carries the real word" AND IT DID NOT.**
   * The descriptions are *"Concrete block, stacked bond"* and *"Blocs de béton,
   * appareil empilé"* — neither carries "soldier" in any language. The sentence
   * was false when written and stood until someone compared it to the strings.
   *
   * ⛔⛔ **THE DESCRIPTIONS OMIT "SOLDIER" AND SHOULD NOT** — see the angle note
   * below. The library cell is 203.2 wide by 406.4 tall, a block on END, which
   * is exactly a soldier course, so the name describes the geometry correctly.
   * The joints align with no inter-row offset, so *"stacked bond"* is
   * demonstrable too; both halves of the name are earned.
   *
   * ⚠⚠ **A ruling was taken on my measurement and the measurement was of the
   * wrong object.** I reported that the geometry showed no soldier course; I had
   * measured the shipped entry, which carried the source hatch's own 90-degree
   * rotation. Wording is with the PM, and the English at least needs "soldier"
   * back. ⚠ The FRENCH term for a soldier course I do not know and will not
   * invent — `appareil` for bond is confirmed, this is not.
   *
   * ## Derived by the same method and the same check as STEEL
   *
   * Read from the HATCH's own definition lines — groups 53, 43/44, 45/46, 49 — at
   * `41` (scale) **= 1.0**, so unlike STEEL there is no division. DXF's 45/46
   * offset is in WORLD coordinates while this file's frame is the LINE's, so each
   * is rotated by −angle.
   *
   * ⚠⚠ **It is in INCHES**: `$INSUNITS 1`, `$MEASUREMENT 0`, checked in the
   * header rather than assumed. ×25.4 gives a 406.4 × 203.2 cell with a 9.525
   * joint — **a 16"×8" block with a 3/8" mortar joint**, which is what a CMU is.
   *
   * ⛔⛔ **AND THAT SIZE IS THE POINT, NOT A MISTAKE.** `ANSI31` is a SECTION
   * hatch at 3.175 units; this is an ELEVATION pattern at the real size of the
   * thing it draws. **Two kinds of pattern with two orders of magnitude between
   * them** — so anything that assumed one spacing, such as a fixed preview scale,
   * meets the other here first.
   *
   * ⚠ It is also the first pattern to use `deltaX`, the per-line shift, which all
   * eight above leave at zero. The pairs 9.525 apart are the joint: a line either
   * side of the mortar, vertical and horizontal, on the block grid.
   *
   * ⛔⛔ **THE ANGLES WERE THE FILE'S OWN 90/180 AND THAT WAS WRONG IN BOTH
   * DIRECTIONS.** A note here used to defend keeping them, arguing only about
   * normalising 180 to 0 — and missed the real problem: **a HATCH's group-53
   * angles already include that hatch's own group-52 pattern angle.** They
   * describe an INSTANCE, not a library entry. This hatch carries `52 = 90`, so
   * the 90/180 baked a drafter's 90-degree rotation into Draft's library.
   *
   * Measured both ways, against a 16" x 8" block (406.4 x 203.2):
   *
   * ```
   *   as shipped, from the picker  (angle 0)    406.4 x 203.2   laid FLAT
   *   as shipped, imported        (angle 90)    203.2 x 406.4   on END
   *   library form, from the picker (angle 0)   203.2 x 406.4   on END
   *   library form, imported      (angle 90)    406.4 x 203.2   laid FLAT
   * ```
   *
   * ⛔ The reference application draws the instance, whose own angles are 90/180 —
   * **laid FLAT**. So the shipped entry showed a FLAT course in the picker under a
   * name that says soldier, **and drew the real imported wall ON END where the
   * reference application draws it flat.** `dxfImport.ts:1826` stores group 52 as
   * `patternAngle`, so the rotation was being applied twice. The library form below
   * is correct in both.
   *
   * ⚠⚠ **And the name was right all along.** 203.2 wide by 406.4 tall is a
   * block on end, which IS a soldier course — so `SOLIDER` is a typo for
   * `SOLDIER` and nothing else. ⛔ I previously measured the shipped entry,
   * found a flat course, and reported that the geometry showed no soldier
   * course. **I had measured an instance and called it a definition**, and a
   * description ruling was taken on the strength of it.
   *
   * ⛔⛔ **AND THAT MAKES IT NO TEST OF `deltaX` AT ALL — measured, all four
   * families.** `deltaX` is exactly one dash period in each (203.2 against a
   * 193.675+9.525 dash, 406.4 against 396.875+9.525), so the phase it shifts
   * comes back to where it started and **the rendered output is identical to
   * `deltaX: 0`.** The field is populated; the behaviour is not exercised.
   *
   * ⚠⚠ **I reported the opposite** — that this being the first non-zero `deltaX`
   * would find any latent assumption that it is zero, and that the passing
   * suites meant none existed. Both halves were wrong: it cannot find one, so
   * the green says nothing either way. ⚠ **The sentence immediately above
   * already said "the shift is a whole period, so the rendered set is
   * identical"** — the refutation was written in this docblock before the claim
   * was made, by me, and I read past it. A value equal to the default tests the
   * field's presence and nothing else; see `hatchSwatch.test.tsx` for the same
   * shape in an assertion whose own message described what it could not see.
   */
  {
    name: "CMU_SOLIDER_STACKED_C",
    description: { kind: "key", key: "hatch.pattern.cmuSoldierStacked" },
    lines: [
      line(0, { x: 0, y: 0 }, 203.2, 406.4, [193.675, -9.525]),
      line(0, { x: 0, y: 9.525 }, 203.2, 406.4, [193.675, -9.525]),
      line(90, { x: 0, y: 0 }, 406.4, 203.2, [396.875, -9.525]),
      line(90, { x: 9.525, y: 0 }, 406.4, 203.2, [396.875, -9.525]),
    ],
  },
];

export function patternByName(name: string): HatchPattern | undefined {
  const target = name.trim().toLowerCase();
  return STANDARD_PATTERNS.find((p) => p.name.toLowerCase() === target);
}

/**
 * The pattern a swatch scale is measured against, and the scale it renders well
 * at: `ANSI31`, spacing 3.175, at 3 — the appearance driving has validated.
 *
 * ⚠ **Stated as a reference pair rather than as a target period on purpose.**
 * The obvious form is a pixel period (9.525 = 3.175 x 3) divided by each
 * pattern's spacing — but `9.525 / 3.175` is `3.0000000000000004`, so the
 * reference pattern would not get back the scale the constant was derived
 * from. As a ratio, `3 * (3.175 / 3.175)` is exactly 3 by construction, and
 * the one case the derivation CLAIMS to preserve is preserved exactly.
 */
export const SWATCH_REFERENCE_SPACING = 3.175;
export const SWATCH_REFERENCE_SCALE = 3;

/**
 * The scale at which `pattern` shows its own structure inside a small fixed box:
 * the one that renders its widest family at the period `ANSI31` renders at.
 *
 * ⛔⛔ **A SINGLE GLOBAL SWATCH SCALE CANNOT SERVE THIS TABLE.** The shipped
 * periods run from 3.175 to 406.4 — a factor of 128 — against a 46x16px box.
 * Measured at the fixed `scale: 3`, `CMU_SOLIDER_STACKED_C` put **one line in
 * the box from each of three families and nothing at all from the fourth**: a
 * vertical at x=0, a vertical at x=28.6, a horizontal at y=0. Two of those are
 * the box's own edges, half-clipped by the stroke, so the picker drew an
 * L-shaped corner and a stray line where blockwork was meant to be.
 *
 * ⚠⚠ **It was not blank, which is why nothing caught it.** An ink check passes
 * on a crop; only asking whether every FAMILY reaches the box distinguishes a
 * pattern from a fragment of one. See `hatchSwatch.test.tsx`.
 *
 * The widest family sets the cell: scaling to the narrowest would push the wide
 * family off the box entirely, which is the defect above.
 *
 * ⚠ A 46x16 box cannot show a 406mm cell AND a 9.5mm joint. This chooses the
 * cell, because the cell is what names the pattern.
 *
 * ⚠⚠ **The conclusion is right and the reason I first gave for it was not.** I
 * wrote that "at the scale that makes the block grid legible the joint collapses
 * below a pixel", implying the two demands conflict directly. Measured, they
 * very nearly do not: a 1px joint needs scale >= 0.1050, a cell no wider than
 * the box needs <= 0.1132, so a window exists. **It is the box HEIGHT that
 * closes it** — at 0.1091 the cell is 44.3 x 22.2px against 16px of height, so
 * the swatch would show one cell cropped top and bottom. A plausible mechanism
 * for a true conclusion is still a guess; see `hatchSwatch.test.tsx` for what
 * the same habit cost three times in this one feature.
 */
export function swatchScaleFor(pattern: { readonly lines: PatternLine[] }): number {
  let widest = 0;
  for (const fam of pattern.lines) widest = Math.max(widest, Math.abs(fam.deltaY));
  // SOLID has no families, and a malformed zero-step one is drawn once at any
  // scale — `generateLines` handles both, so neither needs a scale of its own.
  if (!(widest > 0)) return 1;
  return SWATCH_REFERENCE_SCALE * (SWATCH_REFERENCE_SPACING / widest);
}

/**
 * The factor that turns THIS TABLE's millimetres into a drawing's own space.
 *
 * ⛔⛔ **WITHOUT IT, EVERY HATCH ON AN INCH DRAWING WAS 25.4x TOO COARSE.** The
 * table is authored in millimetres — `ANSI31`'s `3.175` is 1/8" expressed in mm,
 * and `STEEL`'s docblock says so outright. `DEFAULT_UNITS.baseUnit` is
 * `"inches"`, and nothing converted, so `ANSI31` drew 3.175 INCHES where the
 * reference application draws 0.125. Measured across `6200-004 GUEST ROOM.dxf`
 * (`$INSUNITS 1`): 25.4x on ANSI31, ANSI37, STEEL and PLASTI, and 50.8x on DOTS,
 * where a separate factor-of-two disagreement compounded. ⚠ **That second factor was
 * SETTLED on 2026-09-19** — ezdxf's copy of the reference application's table and the
 * drawing's own definition lines both say `DOTS` is 1.5875, so the table entry was
 * corrected and DOTS is now 25.4x like the other four.
 *
 * ⚠⚠ **DERIVED, never written per pattern — a clause decided 2026-08-12**, from
 * the identical ruling on LINETYPES in `shippedTemplates.ts`: *"derived from the
 * base unit rather than written per template, so a fifth template cannot
 * disagree with the four about what an inch is."* A tenth pattern must not be
 * able to disagree with the nine.
 *
 * ⛔⛔ **AND IT IS APPLIED TO A STORED DRAWING PROPERTY, NOT AT RENDER.** It was
 * re-ruled on 2026-09-11 after the first reading was shown to be unsound: units
 * in Draft are a DISPLAY setting over unit-agnostic coordinates (spec §3.1), so
 * deriving pattern geometry from the current unit would mean **a drafter
 * switching their readout from inches to millimetres changed every hatch's
 * spacing by 25.4x.** `Drawing.patternUnitScale` is the mirror of `ltscale`:
 * computed from the unit ONCE, when the drawing is made or read, and stored.
 *
 * ⚠ `unitless` has no conversion — `unitScaleFactor` says so with `null` — and
 * leaving the author's numbers alone is the honest answer there.
 */
export function patternUnitScaleFor(unit: BaseUnit): number {
  return unitScaleFactor("millimeters", unit) ?? 1;
}

/** One generated line of a family: an infinite line, as a point and direction. */
export interface GeneratedLine {
  from: Point;
  /** Unit direction. */
  dir: Point;
  dashes: number[];
}

const DEG = Math.PI / 180;

/**
 * The lines of a pattern that could cross `region`, at the given scale and
 * rotation.
 *
 * Generating only what the region can reach is what keeps a hatch over a small
 * area cheap in a drawing that spans kilometres — the alternative is a family
 * indexed from the world origin, which at survey scale is millions of lines.
 *
 * `maxLines` is a hard stop, not a tuning knob: a pattern scaled to near zero
 * would otherwise generate until the browser dies. Reaching it means the scale is
 * wrong, and the caller reports that rather than hanging.
 */
export function generateLines(
  /**
   * ⚠ Just the FAMILIES, not a whole `HatchPattern`. This reads nothing else —
   * not the name, not the description — and narrowing the parameter to what it
   * uses is what lets a `ResolvedPattern` (which may have come from the drawing
   * rather than the library) be passed without inventing the missing fields.
   */
  pattern: { readonly lines: PatternLine[] },
  region: Bounds,
  options: { scale: number; angle: number; origin: Point },
  maxLines = 20000,
): { lines: GeneratedLine[]; truncated: boolean } {
  const out: GeneratedLine[] = [];
  const scale = Math.abs(options.scale) || 1;
  let truncated = false;

  // The region's circumradius about its centre: any line further than this from
  // the centre cannot touch it, whatever its angle.
  const cx = (region.minX + region.maxX) / 2;
  const cy = (region.minY + region.maxY) / 2;
  const reach = Math.hypot(region.maxX - region.minX, region.maxY - region.minY) / 2;
  if (!(reach > 0)) return { lines: out, truncated: false };

  for (const fam of pattern.lines) {
    const angle = fam.angle * DEG + options.angle;
    const dir = { x: Math.cos(angle), y: Math.sin(angle) };
    // The perpendicular the family steps along.
    const normal = { x: -dir.y, y: dir.x };

    const step = Math.abs(fam.deltaY) * scale;
    // A zero step would step forever without moving. A pattern with one is
    // malformed; drawing its first line beats hanging on it.
    if (!(step > 1e-12)) {
      out.push({
        from: {
          x: options.origin.x + fam.origin.x * scale,
          y: options.origin.y + fam.origin.y * scale,
        },
        dir,
        dashes: fam.dashes.map((d) => d * scale),
      });
      continue;
    }

    /*
     * ⛔⛔ **THE FAMILY ORIGIN IS ROTATED TOO, AND IT WAS NOT.** `dir` and
     * `normal` above take `options.angle`; this added `fam.origin` raw, so a
     * rotated pattern turned its LINES and left their offsets where they were.
     * A pattern does not rotate rigidly under that — it shears.
     *
     * ⚠⚠ Measured on `CMU_SOLIDER_STACKED_C`, whose families sit 9.525 apart
     * along the axes: at `angle: 0` the perpendicular gaps are
     * `[9.525, 184.15, 193.675, 203.2]`; at `angle: 90` they collapse to
     * `[203.2]` — **the two families of each pair land on the SAME line and the
     * mortar joint disappears entirely.** The offset was perpendicular to the
     * line before the rotation and parallel to it after, so it stopped
     * separating anything and became a dash phase instead.
     *
     * ⚠ `ANSI32` and `STEEL` hide this: their offsets lie along x while their
     * families sit at 45 degrees, so the projection onto the rotated normal
     * keeps the same magnitude and the gaps look untouched. **Four of the eight
     * line patterns carry a non-zero family origin and only one of them could
     * ever have shown the defect** — which is why it survived until a pattern
     * with axis-aligned families arrived.
     *
     * ⚠ `options.origin` is NOT rotated: it is the hatch's own origin, the
     * point the pattern rotates about.
     */
    const cosA = Math.cos(options.angle);
    const sinA = Math.sin(options.angle);
    const ox = fam.origin.x * scale;
    const oy = fam.origin.y * scale;
    const base = {
      x: options.origin.x + ox * cosA - oy * sinA,
      y: options.origin.y + ox * sinA + oy * cosA,
    };
    // Where the region's centre sits in the family's perpendicular coordinate,
    // in units of `step` — so the loop is indexed from the region, not the origin.
    const centreOffset = (cx - base.x) * normal.x + (cy - base.y) * normal.y;
    const first = Math.floor((centreOffset - reach) / step);
    const last = Math.ceil((centreOffset + reach) / step);

    const dashes = fam.dashes.map((d) => d * scale);
    const shift = fam.deltaX * scale;

    for (let i = first; i <= last; i++) {
      if (out.length >= maxLines) {
        truncated = true;
        return { lines: out, truncated };
      }
      const along = shift * i;
      out.push({
        from: {
          x: base.x + normal.x * step * i + dir.x * along,
          y: base.y + normal.y * step * i + dir.y * along,
        },
        dir,
        dashes,
      });
    }
  }

  return { lines: out, truncated };
}
