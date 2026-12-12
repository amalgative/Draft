/**
 * DWG's two richest entities, WRITTEN — the inverse of `readDwgSpline` and
 * `readDwgMText` in `dwg.ts`, and of everything those two readers step over.
 *
 * ⚠⚠ **`dwgBitWriter.ts` is the floor, `dwgEntityWriter.ts` the first storey
 * and `dwgEntityWriter2.ts` the second.** Nothing here packs a bit of its own:
 * every primitive comes from those files, and the common entity data goes
 * through `writeDwgCommon` so that a version gate lives in one place. The one
 * exception is §2.11's `CMC`, which `DwgBitWriter` has no method for and which
 * MTEXT's background needs — see {@link writeDwgCmc}.
 *
 * ## ⛔⛔ WHY THESE TWO ARE THE DANGEROUS ONES
 *
 * **SPLINE is where a wrong field order produces a plausible CURVE rather than
 * an error.** Degree, knots, control points and weights are four length-
 * prefixed arrays whose lengths are declared in one place and consumed in
 * another, a rational spline's weights are gated on a flag that is *"an echo"*
 * of another flag, and R2013 **overrides the scenario the stream just stated**.
 * A record read with the knots and the control points transposed still draws.
 *
 * **MTEXT is where the reader stops less than half way.** `readDwgMText`
 * consumes ten fields and the data stream holds up to thirty-four; everything
 * after the text — the linespacing, the background, R2018's annotation block and
 * its redundant copy of seven earlier fields, the columns — is in the file, is
 * positional, and has never been read by anything in this repository. **A writer
 * cannot be the inverse of that reader's return type. It has to be the inverse
 * of the whole prescription**, and the prescription is §20.4.46.
 *
 * ## ⚠ The oracle, and the exact shape of what it cannot see
 *
 * `dwgEntityWriter3.test.ts` decodes real objects, re-encodes them
 * through this file and compares the **bits** — 11,879 SPLINEs and 1,039 MTEXTs
 * from twenty-one drawings in three versions. A round trip through `DwgBits`
 * would pass for a writer emitting a legal spelling no file contains and is
 * blind by construction to an encoder and a decoder wrong in the same
 * direction. The branch list that corpus cannot reach is in that test's header,
 * and it is long: **no real spline is rational, weighted or periodic, and no
 * real MTEXT has a background or columns.**
 */

import { DwgBitWriter } from "./dwgBitWriter";
import { writeDwgCommon, type DwgWriteCommon } from "./dwgEntityWriter";

/** §20.3's type code for SPLINE — 36 decimal, which is the number §20.4.40 names. */
export const DWG_TYPE_SPLINE = 0x24;
/** §20.3's type code for MTEXT — 44 decimal. */
export const DWG_TYPE_MTEXT = 0x2c;

// ────────────────────────────────────────────────────────────────────────────
// SPLINE — §20.4.40
// ────────────────────────────────────────────────────────────────────────────

/**
 * §20.4.40's SPLINE, as a writer needs it.
 *
 * ## ⛔⛔ THE SCENARIO IS TWO NUMBERS AND THE READER RETURNS ONE
 *
 * §20.4.40 opens with a `BL` scenario and then, on R2013+, two more `BL`s whose
 * combination **overrides it**: *"The scenario flag becomes 1 if the knot
 * parameter is Custom or has no fit data, otherwise 2."* `DwgSpline.scenario`
 * is the OVERRIDDEN value, and the two flags that produced it are consumed and
 * dropped — so a writer taking its input from the reader's output could not
 * reproduce a single R2013+ spline's bits.
 *
 * ⚠ **Measured over twenty-one drawings: 5,139 splines carry the R2013 fields,
 * all 5,139 state scenario 1, and 16 of them mean 2.** Not one real spline
 * states 2. So {@link scenario} here is the STATED value — what goes on the
 * wire — and {@link splineFlags} and {@link knotParameter} are what decide which
 * arm follows it. {@link dwgSplineScenario} is the override, written once.
 */
export interface DwgWriteSpline {
  /**
   * §20.4.40's leading `BL`, **as stated** — not the value the override
   * produces. See this interface's note.
   */
  scenario: number;
  /**
   * §20.4.40's R2013+ *"Spline flags 1"* — `1` method fit points, `2` CV frame
   * show, `4` is closed, `8` use knot parameter.
   *
   * ⚠ Bit 4 is the ONLY source of {@link closed} on a scenario-2 record, which
   * is why the reader folds it into its own `closed` and why this writer keeps
   * the two apart: on a scenario-1 record the stream carries both, and they are
   * allowed to disagree.
   *
   * ⚠ Ignored below R2013, where the field is not on the wire at all.
   */
  splineFlags: number;
  /** §20.4.40's R2013+ knot parameter — 0 chord, 1 square root, 2 uniform, 15 custom. */
  knotParameter: number;
  /** §20.4.40's `BL` degree. ⚠ The reader refuses anything outside 1..32; so does this. */
  degree: number;

  // ── scenario 2 ──────────────────────────────────────────────────────────
  /** Group 44. Scenario 2 only. */
  fitTolerance: number;
  /** Group 12, *"(normalized)"*. ⚠ Draft stores tangents as ANGLES; this is the vector. */
  startTangent: readonly [number, number, number];
  /** Group 13. */
  endTangent: readonly [number, number, number];
  /** Group 74's points. ⚠ The count is a `BL` even though DXF calls it a short. */
  fitPoints: readonly (readonly [number, number, number])[];

  // ── scenario 1 ──────────────────────────────────────────────────────────
  /** §20.4.40's *"flag bit 2"*. ⚠ NOT the same question as {@link weighted}. */
  rational: boolean;
  /** §20.4.40's *"flag bit 0"*. */
  closed: boolean;
  /** §20.4.40's *"flag bit 1"*. */
  periodic: boolean;
  /** Group 42. */
  knotTolerance: number;
  /** Group 43. */
  controlTolerance: number;
  /**
   * §20.4.40's `Weight` BIT — *"seems to be an echo of the 4 bit on the flag"*.
   *
   * ⛔⛔ **This is what says a weight follows each control point, and it is a
   * SEPARATE field from {@link rational}.** The reader surfaces only the weight
   * array, so an empty array is ambiguous: a record with the bit set and zero
   * control points and a record with the bit clear are both `weights: []`, and
   * they are one bit apart on the wire. Carried rather than derived.
   */
  weighted: boolean;
  /** Group 72's knots, in order. */
  knots: readonly number[];
  /** Group 10's control points, in order. */
  controlPoints: readonly (readonly [number, number, number])[];
  /**
   * Group 41's weights — one per control point when {@link weighted}, empty
   * otherwise.
   *
   * ⛔⛔ **WRITTEN AS `BD`, AND THAT IS THE LEAST-EVIDENCED DECISION IN THIS
   * FILE.** §20.4.40's table letters this field `D`, a code **that does not
   * appear in the specification's own type legend** and that occurs exactly
   * twice in the whole document — here, and on DIMENSION (RADIUS)'s leader
   * length. Every other double in the same table is `BD`, and `dwg.ts` reads it
   * as `BD`; this writer stays the reader's inverse.
   *
   * ⚠⚠ **Nothing in the corpus can settle it: 0 of 11,879 real splines set
   * {@link weighted}, and the corpus holds no radial dimension either.** If `D`
   * means a raw uncompressed double, every rational spline Draft writes is
   * wrong from its first weight onward — and would still be a curve.
   */
  weights: readonly number[];
}

/**
 * §20.4.40's scenario override, written once so the reader and the writer
 * cannot drift.
 *
 * ⚠ The rule is the specification's sentence, not a reading of it: *"The
 * scenario flag becomes 1 if the knot parameter is Custom or has no fit data,
 * otherwise 2."* Below R2013 there is no override and the stated value stands.
 *
 * ⚠⚠ **`(splineFlags & 1) === 0` is *"has no fit data"*** — bit 1 is *"method
 * fit points"*. Measured: the 16 splines that take the override have flags `9`
 * (method fit points + use knot parameter) and knot parameter `0` (chord); the
 * other 5,123 have flags `0` and knot parameter `15` (custom), so **each of the
 * two clauses alone would give the same answer on every real spline** and the
 * corpus cannot tell which one is doing the work.
 */
export function dwgSplineScenario(spline: DwgWriteSpline, r2013Plus: boolean): number {
  if (!r2013Plus) return spline.scenario;
  if (spline.knotParameter === 15 || (spline.splineFlags & 1) === 0) return 1;
  return 2;
}

/**
 * Writes one SPLINE's own fields — §20.4.40, everything after the common data.
 *
 * ## ⛔⛔ THE REFUSALS, AND WHY EACH ONE IS A REFUSAL
 *
 * Every guard below names a way of producing a file that **parses and draws the
 * wrong curve**. A writer that quietly dropped the offending field instead
 * would hand the reader a spline, and a spline is very hard to look at and doubt.
 *
 * | guard | what writing it anyway produces |
 * |---|---|
 * | degree outside 1..32 | a record `readDwgSpline` returns `null` for |
 * | weights present without the bit | the weights vanish; the curve loses its rationality |
 * | the bit without one weight per control point | the reader takes a control point's X as a weight, and every coordinate after it shifts |
 * | fit points on a scenario-1 record | silently dropped — the curve loses its constraints |
 * | knots, control points or weights on a scenario-2 record | silently dropped |
 * | the knot identity broken | see below |
 *
 * ⚠⚠ **The knot identity is a rule this writer IMPOSES, and it is the only
 * guard here that the format does not state.** `numknots === numctrlpts +
 * degree + 1` is a property of a B-spline; **11,863 of 11,863 real scenario-1
 * splines satisfy it**, and it is what caught a real defect on the reading side
 * when no coordinate comparison could have. ⚠ **0 of those 11,863 are periodic**,
 * and a periodic spline is the case most likely to want a different count — so
 * a caller that needs one meets this refusal rather than a silently broken
 * curve, and that is the deliberate choice rather than an oversight.
 */
export function writeDwgSplineBody(
  w: DwgBitWriter,
  spline: DwgWriteSpline,
  r2013Plus: boolean,
): void {
  if (!Number.isInteger(spline.degree) || spline.degree < 1 || spline.degree > 32) {
    throw new Error(`a spline of degree ${spline.degree} is one the reader refuses`);
  }
  const scenario = dwgSplineScenario(spline, r2013Plus);
  if (scenario !== 1 && scenario !== 2) {
    throw new Error(`a spline scenario of ${scenario} names neither control points nor fit points`);
  }

  w.bl(spline.scenario);
  if (r2013Plus) {
    w.bl(spline.splineFlags);
    w.bl(spline.knotParameter);
  }
  w.bl(spline.degree);

  if (scenario === 2) {
    if (spline.knots.length !== 0 || spline.controlPoints.length !== 0 || spline.weights.length !== 0) {
      throw new Error(
        `this spline stores fit points, so its ${spline.knots.length} knots, ` +
          `${spline.controlPoints.length} control points and ${spline.weights.length} weights would be dropped`,
      );
    }
    w.bd(spline.fitTolerance);
    w.bd3(spline.startTangent);
    w.bd3(spline.endTangent);
    w.bl(spline.fitPoints.length);
  } else {
    if (spline.fitPoints.length !== 0) {
      throw new Error(
        `this spline stores control points, so its ${spline.fitPoints.length} fit points would be dropped`,
      );
    }
    if (spline.weighted && spline.weights.length !== spline.controlPoints.length) {
      throw new Error(
        `${spline.weights.length} weights for ${spline.controlPoints.length} control points ` +
          `would displace every coordinate after the first`,
      );
    }
    if (!spline.weighted && spline.weights.length !== 0) {
      throw new Error(`${spline.weights.length} weights would be dropped with the weight bit clear`);
    }
    if (spline.knots.length !== spline.controlPoints.length + spline.degree + 1) {
      throw new Error(
        `${spline.knots.length} knots for ${spline.controlPoints.length} control points of ` +
          `degree ${spline.degree} is not a B-spline knot vector`,
      );
    }
    w.b(spline.rational ? 1 : 0);
    w.b(spline.closed ? 1 : 0);
    w.b(spline.periodic ? 1 : 0);
    w.bd(spline.knotTolerance);
    w.bd(spline.controlTolerance);
    w.bl(spline.knots.length);
    w.bl(spline.controlPoints.length);
    w.b(spline.weighted ? 1 : 0);
  }

  // ⚠⚠ The three arrays are written in THIS order and nowhere else: all the
  // knots, then the control points each with its own weight INTERLEAVED, then
  // the fit points. A writer that put the weights in a block of their own after
  // the control points would produce the same bit COUNT and a different curve.
  for (const knot of spline.knots) w.bd(knot);
  for (let i = 0; i < spline.controlPoints.length; i++) {
    w.bd3(spline.controlPoints[i]!);
    if (spline.weighted) w.bd(spline.weights[i]!);
  }
  for (const point of spline.fitPoints) w.bd3(point);
}

/**
 * Writes one whole SPLINE data stream — §20.2's preamble, §20.4.1's common data
 * and §20.4.40's fields.
 *
 * ⚠ **A SPLINE has no `TV` of its own**, and measured over twenty-one drawings
 * **0 of 11,879 carry a string stream** — so its data stream runs to §20.1's
 * *"string stream present"* bit and `dwgDataStreamEnd` is the completeness
 * oracle directly, with no subtraction.
 */
export function writeDwgSpline(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  spline: DwgWriteSpline,
  r2010Plus: boolean,
  r2013Plus: boolean,
): void {
  if (common.type !== DWG_TYPE_SPLINE) {
    throw new Error(`writeDwgSpline was handed type 0x${common.type.toString(16)}`);
  }
  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  writeDwgSplineBody(w, spline, r2013Plus);
}

// ────────────────────────────────────────────────────────────────────────────
// MTEXT — §20.4.46
// ────────────────────────────────────────────────────────────────────────────

/**
 * §2.11's `CMC` — the OBJECT colour, which is not §2.11's `ENC` entity colour.
 *
 * ⚠⚠ **`CMC` always carries the RGB long; `ENC` carries one only when its
 * 0x8000 flag is set, and puts its flags in the short's HIGH byte where `CMC`
 * has no flags at all.** Treating one as the other costs 32 bits in whichever
 * direction you get it wrong. `DwgBits` has both and `DwgBitWriter` has neither,
 * which is why the `ENC` half lives in `dwgEntityWriter.ts` and this half here.
 */
export interface DwgWriteCmc {
  /** §2.11: *"color index (always 0)"*. Written as given rather than as 0. */
  index: number;
  rgb: number;
  /** §2.11's colour byte — `1` a colour name follows, `2` a book name follows. */
  flags: number;
}

/**
 * Writes §2.11's `CMC`.
 *
 * ⛔⛔ **The two `TV`s its flags announce are NOT written here.** On R2007+ every
 * `TV` in an object lives in §20.1's string stream at the far end of the object,
 * so the colour name and the book name belong to {@link dwgMTextStrings} and the
 * data stream has nothing to write for them. Emitting them here would put text
 * in the middle of the numbers and move every field after it.
 */
export function writeDwgCmc(w: DwgBitWriter, cmc: DwgWriteCmc): void {
  w.bs(cmc.index);
  w.bl(cmc.rgb);
  w.rc(cmc.flags);
}

/** §20.4.46's background block — present only when the background flags say so. */
export interface DwgWriteMTextBackground {
  /**
   * Group 45.
   *
   * ⚠ §20.4.46 letters this `BL` and then says *"default = 1.5"*, which a `BL`
   * cannot hold. The `BL` is written, because that is what the table says and
   * **0 of 1,039 real MTEXTs reach this branch** — so there is nothing to check
   * it against and a guess dressed as a correction would read as a measurement.
   */
  scaleFactor: number;
  /** Group 63. */
  color: DwgWriteCmc;
  /** Group 441. */
  transparency: number;
}

/** §20.4.46's column block — present only when the column type is not 0. */
export interface DwgWriteMTextColumns {
  /** Group 72. ⚠ A count, and it governs {@link heights} only on a DYNAMIC column. */
  heightCount: number;
  /** Group 44. */
  width: number;
  /** Group 45. */
  gutter: number;
  /** Group 73. */
  autoHeight: boolean;
  /** Group 74. */
  flowReversed: boolean;
  /**
   * Group 46's heights.
   *
   * ⚠⚠ **Written only when the columns are DYNAMIC and NOT auto-height** — two
   * conditions, and §20.4.46 states them together as *"if not auto height and
   * column type is dynamic columns"*. A static column carries the count and no
   * heights, so a writer that keyed the loop on the count alone would append
   * `heightCount` doubles to a record that has no room for them.
   */
  heights: readonly number[];
}

/**
 * §20.4.46's R2018+ *"not annotative"* block — everything the `Is NOT
 * annotative` bit gates.
 *
 * ⚠⚠ **`null` on the MTEXT means the bit is CLEAR and the object IS annotative**,
 * and then the data stream simply ends. Measured: **36 of 630 R2018 MTEXTs are
 * annotative and 594 are not**, and both land exactly on the string stream, so
 * the bit's polarity is settled by the corpus rather than by its name.
 */
export interface DwgWriteMTextAnnotation {
  /** §20.4.46's *"Version"*, default 0. ⚠ Measured: **4** on all 594, never 0. */
  version: number;
  /** §20.4.46's *"Default flag"*, default true. Measured: set on all 594. */
  defaultFlag: boolean;

  /**
   * ## ⛔⛔ §20.4.46's REDUNDANT FIELDS — AND THEIR ORDER IS NOT THE FIRST
   * BLOCK'S ORDER
   *
   * Seven fields repeat here, and **two pairs are transposed relative to where
   * they first appeared**:
   *
   * | first block | this block |
   * |---|---|
   * | insertion, extrusion, **x-axis** | **x-axis**, insertion |
   * | extents **height**, extents **width** | extents **width**, extents **height** |
   *
   * ⚠⚠ **Both transpositions are MEASURED, not read off the table.** All 594
   * records carry an extents height that differs from their extents width, and
   * the redundant pair matches only in the transposed reading — `0 of 594` the
   * other way round. The rectangle pair is thinner: 572 of the 594 have width
   * and height both zero, so **22 records are the entire evidence for that
   * one**, and they agree.
   *
   * ⚠ Every one of the seven equals its first-block twin, bit for bit, on all
   * 594. **They are nevertheless carried rather than derived**, because §20.4.46
   * permits them to differ and nothing in the format says a reader requires
   * otherwise — deriving one is a guess that reads as a fact.
   */
  attachmentPoint: number;
  xAxis: readonly [number, number, number];
  insertion: readonly [number, number, number];
  rectWidth: number;
  rectHeight: number;
  extentsWidth: number;
  extentsHeight: number;

  /** Group 71 — 0 none, 1 static, 2 dynamic. */
  columnType: number;
  /** ⛔ Must be non-null exactly when {@link columnType} is not 0. */
  columns: DwgWriteMTextColumns | null;
}

/**
 * §20.4.46's MTEXT, as a writer needs it.
 *
 * ## ⛔⛔ THE READER RETURNS NINE OF THESE FIELDS AND THE STREAM HAS THIRTY-FOUR
 *
 * `readDwgMText` stops at the text. Everything below the text in this interface
 * is in every real MTEXT, is positional, and **has never been read by anything
 * in this repository** — so none of it could be recovered from the reader's
 * output, and a writer built on `DwgMText` would truncate the record at the
 * string stream and displace the handle stream by hundreds of bits.
 *
 * | field | where | what the reader does |
 * |---|---|---|
 * | `rectHeight` | §20.4.46, R2007+ | read into a variable that is returned and **used by nothing** |
 * | extents height / width | §20.4.46 | consumed, dropped |
 * | linespacing style / factor | R2000+ | **never read at all** |
 * | the unknown bit | R2000+ | never read |
 * | background flags and its whole block | R2004+ | never read |
 * | `Is NOT annotative` and its whole block | R2018+ | never read |
 * | the seven redundant fields | R2018+ | never read |
 * | column type and column data | R2018+ | never read |
 *
 * ▶ `rectHeight` is the interesting row: it **is** on `DwgMText` and **27 of
 * 898** real MTEXTs across the three main drawings carry a non-zero one (35 of
 * 1,039 across twenty-one), so it is a field that survives the read and dies on
 * the way to the drawing. The others never reach the reader's return at all.
 */
export interface DwgWriteMText {
  insertion: readonly [number, number, number];
  /** Group 210. ⚠ §20.4.46: real files do not even normalise it to unit length. */
  extrusion: readonly [number, number, number];
  /** Group 11 — the text's x-axis VECTOR, which real files do keep as a unit. */
  xAxis: readonly [number, number, number];
  /** Group 41. */
  rectWidth: number;
  /** Group 46, R2007+. ⚠ Absent on an older file, and everything after it shifts. */
  rectHeight: number;
  /** Group 40. */
  height: number;
  /** Group 71 — where the block hangs off the insertion point. */
  attachment: number;
  /** Group 72 — a drawing DIRECTION, not an alignment. */
  drawingDirection: number;
  /** ⚠ Undocumented and not in DXF; non-zero on all 1,039 real MTEXTs. */
  extentsHeight: number;
  /** ⚠ Likewise. Its ORDER against the height is what the redundant block transposes. */
  extentsWidth: number;
  /**
   * The whole text as one string — groups 1 and 3 joined.
   *
   * ⚠⚠ **On R2007+ this goes in §20.1's STRING STREAM and NOTHING is written
   * for it in the data stream.** See {@link dwgMTextStrings}. Measured: all
   * 1,039 real MTEXTs carry a string stream holding **exactly one** string, and
   * none of the three main drawings' 898 splits its text across a group 3.
   */
  text: string;
  /** Group 73, R2000+. ⚠ Measured: `1` on all 1,039. */
  linespacingStyle: number;
  /** Group 44, R2000+. */
  linespacingFactor: number;
  /** §20.4.46's unnamed R2000+ bit. ⚠ Measured: clear on all 1,039. */
  unknownBit: boolean;
  /**
   * Group 90, R2004+ — `1` fill, `2` drawing fill colour, `0x10` text frame
   * (R2018+).
   *
   * ⚠ Measured: **0 on all 1,039**, so {@link background} is never present in
   * any drawing anyone here has opened.
   */
  backgroundFlags: number;
  /**
   * ⛔ Must be non-null exactly when the flags demand it — bit `0x01`, or on
   * R2018 bit `0x10`. **The R2018 clause is a version gate on a CONDITION
   * rather than on a field**, which is a shape nothing else in §20.4.46 has: the
   * same flag word means different things to two readers of the same record.
   */
  background: DwgWriteMTextBackground | null;
  /**
   * §20.4.46's R2018+ block, or `null` when the object IS annotative.
   *
   * ⚠ Ignored below R2018, where the bit is not on the wire — and the AC1024
   * and AC1027 halves of the corpus are exactly that case, 445 MTEXTs of the
   * 1,039.
   */
  notAnnotative: DwgWriteMTextAnnotation | null;
  /**
   * §2.11's colour name, when the background colour's flag `1` announces one.
   *
   * ⚠⚠ **A `TV` inside a `CMC` inside a conditional inside a conditional, and
   * 0 of 1,039 real MTEXTs reach it.** It is here because {@link dwgMTextStrings}
   * would otherwise be wrong for a record that has one, and because a string
   * stream that is one string short does not fail — it reads the NEXT object's
   * business as text.
   */
  backgroundColorName: string | null;
  /** §2.11's book name, flag `2`. Same standing as {@link backgroundColorName}. */
  backgroundBookName: string | null;
}

/**
 * Every `TV` an MTEXT owns, **in prescription order** — what
 * `writeDwgStringStream` needs.
 *
 * ⛔⛔ **AN EMPTY MTEXT STILL HAS A STRING STREAM.** `writeDwgStringStream`
 * writes one clear bit for an empty LIST and a set bit plus one `BS` zero code
 * per field for a list of empty strings, and **339 real objects across the
 * corpus are the second case** — the flag says whether the object has `TV`
 * FIELDS, not whether it has text. MTEXT always has at least the text field, so
 * this function **never returns an empty array**, and a caller that special-cased
 * `text === ""` into "no string stream" would drop the field and still produce a
 * file that parses.
 *
 * ⚠ The order is §20.4.46's: the text, then the background colour's two optional
 * names. There is no count and no delimiter in the stream — the reader knows how
 * many to take because it knows the type — so an extra or a missing string here
 * is silently the next object's problem.
 */
export function dwgMTextStrings(mtext: DwgWriteMText): string[] {
  const strings = [mtext.text];
  if (mtext.backgroundColorName !== null) strings.push(mtext.backgroundColorName);
  if (mtext.backgroundBookName !== null) strings.push(mtext.backgroundBookName);
  return strings;
}

/** Whether §20.4.46's background block is on the wire for these flags. */
function backgroundPresent(flags: number, r2018Plus: boolean): boolean {
  return (flags & 0x01) !== 0 || (r2018Plus && (flags & 0x10) !== 0);
}

/**
 * Writes one MTEXT's own fields — §20.4.46, everything after the common data
 * and **nothing of the string stream**.
 *
 * ⚠⚠ The text is absent from this function's output by design. See
 * {@link dwgMTextStrings}; `writeDwgObject` puts it where §20.1 says it goes.
 *
 * ⚠ The STYLE handle (group 7) and the R2018 registered-application handle are
 * absent too: §20.4.46 lists both as `H`, and every `H` in an object lives in
 * the HANDLE stream. They are `dwgHandleWriter.ts`'s, not this file's.
 */
export function writeDwgMTextBody(
  w: DwgBitWriter,
  mtext: DwgWriteMText,
  r2007Plus: boolean,
  r2018Plus: boolean,
): void {
  if ((mtext.background !== null) !== backgroundPresent(mtext.backgroundFlags, r2018Plus)) {
    throw new Error(
      `background flags 0x${mtext.backgroundFlags.toString(16)} and a ` +
        `${mtext.background === null ? "missing" : "supplied"} background block disagree`,
    );
  }
  if (mtext.background === null && (mtext.backgroundColorName !== null || mtext.backgroundBookName !== null)) {
    throw new Error("a background color name without a background block has nowhere in the record to live");
  }
  if (mtext.background !== null) {
    const wantColorName = (mtext.background.color.flags & 1) !== 0;
    const wantBookName = (mtext.background.color.flags & 2) !== 0;
    if (wantColorName !== (mtext.backgroundColorName !== null) || wantBookName !== (mtext.backgroundBookName !== null)) {
      throw new Error(
        `the background color byte 0x${mtext.background.color.flags.toString(16)} and the supplied ` +
          `names disagree, so the string stream would be the wrong length`,
      );
    }
  }

  w.bd3(mtext.insertion);
  w.bd3(mtext.extrusion);
  w.bd3(mtext.xAxis);
  w.bd(mtext.rectWidth);
  // ⚠ R2007+ ONLY. On an older file there is no such field and everything after
  // it moves by however many bits a BD took — which for a zero is two.
  if (r2007Plus) w.bd(mtext.rectHeight);
  w.bd(mtext.height);
  w.bs(mtext.attachment);
  w.bs(mtext.drawingDirection);
  // ⚠⚠ HEIGHT then WIDTH. The redundant block below writes the same two the
  // other way round; see DwgWriteMTextAnnotation.
  w.bd(mtext.extentsHeight);
  w.bd(mtext.extentsWidth);
  // ⚠ The text's place in the prescription. Nothing is written.

  // R2000+ — and the whole corpus is R2010 or later, so these are unconditional
  // here for the same reason `dwgEntityWriter.ts` gates on the reader's gates:
  // there is no R14 file in the corpus and no reader arm that omits them.
  w.bs(mtext.linespacingStyle);
  w.bd(mtext.linespacingFactor);
  w.b(mtext.unknownBit ? 1 : 0);

  // R2004+
  w.bl(mtext.backgroundFlags);
  if (mtext.background !== null) {
    w.bl(mtext.background.scaleFactor);
    writeDwgCmc(w, mtext.background.color);
    w.bl(mtext.background.transparency);
  }

  if (!r2018Plus) {
    // ⛔ Below R2018 there is no bit and no block, so an annotation supplied
    // anyway would be dropped without trace. 445 of the 1,039 real MTEXTs are
    // in this arm, so this is a hole a caller can reach with a real drawing.
    if (mtext.notAnnotative !== null) {
      throw new Error("an annotation block has nowhere to live in a pre-2018 MTEXT");
    }
    return;
  }
  w.b(mtext.notAnnotative !== null ? 1 : 0);
  const block = mtext.notAnnotative;
  if (block === null) return;

  w.bs(block.version);
  w.b(block.defaultFlag ? 1 : 0);
  // ⚠ The registered-application handle sits here in the prescription and in
  // the handle stream on the wire.
  w.bl(block.attachmentPoint);
  // ⚠⚠ X-AXIS BEFORE INSERTION, and no extrusion between them — the opposite of
  // the leading block. Measured on 594 records.
  w.bd3(block.xAxis);
  w.bd3(block.insertion);
  w.bd(block.rectWidth);
  w.bd(block.rectHeight);
  // ⚠⚠ WIDTH then HEIGHT here. Transposed against the leading block, and 594
  // records with distinct extents say so.
  w.bd(block.extentsWidth);
  w.bd(block.extentsHeight);

  w.bs(block.columnType);
  if ((block.columnType !== 0) !== (block.columns !== null)) {
    throw new Error(
      `column type ${block.columnType} and a ${block.columns === null ? "missing" : "supplied"} column block disagree`,
    );
  }
  if (block.columns === null) return;

  const columns = block.columns;
  w.bl(columns.heightCount);
  w.bd(columns.width);
  w.bd(columns.gutter);
  w.b(columns.autoHeight ? 1 : 0);
  w.b(columns.flowReversed ? 1 : 0);
  // ⛔ TWO conditions, not one. A static column carries the count and no heights.
  const heightsFollow = !columns.autoHeight && block.columnType === 2;
  if (!heightsFollow) {
    if (columns.heights.length !== 0) {
      throw new Error(
        `${columns.heights.length} column heights have no place in a ` +
          `${columns.autoHeight ? "auto-height" : "static"} column record`,
      );
    }
    return;
  }
  if (columns.heights.length !== columns.heightCount) {
    throw new Error(
      `${columns.heights.length} column heights against a declared count of ${columns.heightCount} ` +
        `would leave the reader inside the handle stream`,
    );
  }
  for (const height of columns.heights) w.bd(height);
}

/**
 * Writes one whole MTEXT data stream — §20.2's preamble, §20.4.1's common data
 * and §20.4.46's fields, **without the text**.
 *
 * ⚠⚠ **The data stream of an MTEXT does NOT reach `dwgDataStreamEnd`.** It ends
 * where §20.1's string data begins, which is `dwgDataStreamEnd − 16 − (the
 * string data's bit count)`. Measured over twenty-one drawings: **1,039 of 1,039
 * land there exactly**, and all 1,039 take §20.1's one-short size form.
 *
 * ⚠ `r2007Plus` is a third version question, separate from `r2010Plus` and
 * `r2013Plus`, and it governs `rectHeight` alone. Every file in the corpus is
 * R2010 or later, so no real object distinguishes `r2007Plus = false` from a
 * reader that never asks — which is exactly why it is a parameter.
 */
export function writeDwgMText(
  w: DwgBitWriter,
  common: DwgWriteCommon,
  mtext: DwgWriteMText,
  r2010Plus: boolean,
  r2013Plus: boolean,
  r2018Plus: boolean,
  r2007Plus = true,
): void {
  if (common.type !== DWG_TYPE_MTEXT) {
    throw new Error(`writeDwgMText was handed type 0x${common.type.toString(16)}`);
  }
  writeDwgCommon(w, common, r2010Plus, r2013Plus);
  writeDwgMTextBody(w, mtext, r2007Plus, r2018Plus);
}
